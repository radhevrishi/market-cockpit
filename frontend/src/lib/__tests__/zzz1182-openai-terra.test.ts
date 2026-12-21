import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { anthropicMessages, costOf, openaiModel, pricingFor, toOpenAIRequest } from '../anthropic-meter';

test('gpt-6.1-terra priced $1 / $5 / $0.05 cached', () => {
  assert.deepEqual(pricingFor('gpt-6.1-terra'), { input: 1, output: 5, cacheRead: 0.05, cacheWrite: 1 });
  assert.equal(costOf('gpt-6.1-terra', { input_tokens: 1_000_000, output_tokens: 1_000_000 }), 6);
});

test('an unknown model is charged a high fallback rate, never 0 (caps keep working)', () => {
  assert.ok(costOf('gpt-7-nova', { input_tokens: 1_000_000, output_tokens: 0 }) >= 3);
  assert.equal(costOf('some-embedding-x', { input_tokens: 1_000_000 }), 0);
});

test('GPT-6 is sent as a reasoning model (reasoning effort, room for hidden tokens)', () => {
  const r = toOpenAIRequest({ model: 'x', max_tokens: 1000, messages: [{ role: 'user', content: 'hi' }] } as any, 'gpt-6.1-terra', 'low');
  assert.equal(r.reasoning_effort, 'low'); assert.equal(r.max_completion_tokens, 6000); assert.equal(r.temperature, undefined);
});

function configureTestOpenAI(t: TestContext) {
  const vars = { OPENAI_MODEL: undefined, OPENAI_API_KEY: 'synthetic-only', AI_PROVIDER: 'openai', AI_RESERVE_OFF: '1' };
  for (const [name, value] of Object.entries(vars)) {
    const saved = process.env[name];
    t.after(() => { if (saved === undefined) delete process.env[name]; else process.env[name] = saved; });
    if (value === undefined) delete process.env[name]; else process.env[name] = value;
  }
}

test('a refused optional model retries once with the configured, metered default', async t => {
  configureTestOpenAI(t);
  assert.equal(openaiModel(), 'gpt-6.1-terra');
  const models: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'https://api.openai.com/v1/chat/completions');
    const { model, reasoning_effort } = JSON.parse(String(init.body));
    models.push(model);
    if (models.length === 1) return Response.json({ error: { code: 'model_not_found', message: 'The model does not exist.' } }, { status: 404 });
    assert.equal(reasoning_effort, 'none');
    return Response.json({ model, choices: [{ message: { content: 'ready' } }], usage: { prompt_tokens: 10, completion_tokens: 5 } });
  });
  const r = await anthropicMessages('model-test', {
    model: 'unused', max_tokens: 100, messages: [{ role: 'user', content: 'test' }],
  }, { openaiModel: 'gpt-5' });
  assert.equal(r.status, 200);
  assert.deepEqual(models, ['gpt-5', 'gpt-6.1-terra']);
  assert.equal((await r.json()).model, 'gpt-6.1-terra');
});

test('Terra function tools use Responses and return the same verified-tool contract', async t => {
  configureTestOpenAI(t);
  const tool = { name: 'file_result', input_schema: { type: 'object', properties: { value: { type: 'number' } }, required: ['value'], additionalProperties: false } };
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'https://api.openai.com/v1/responses');
    const request = JSON.parse(String(init.body));
    assert.equal(request.model, 'gpt-6.1-terra');
    assert.equal(request.store, false);
    assert.equal(request.max_output_tokens, 4200);
    assert.deepEqual(request.input.find((message: { role: string }) => message.role === 'user'), { role: 'user', content: [{ type: 'input_file', filename: 'filing-1.pdf', file_data: 'data:application/pdf;base64,JVBERg==' }, { type: 'input_text', text: 'Extract the number.' }] });
    assert.deepEqual(request.tool_choice, { type: 'function', name: tool.name });
    assert.deepEqual(request.tools[0], { type: 'function', name: tool.name, description: '', parameters: tool.input_schema, strict: true });
    return Response.json({ model: request.model, status: 'completed', output: [{ type: 'function_call', call_id: 'c1', name: tool.name, arguments: '{"value":42}' }], usage: { input_tokens: 200, input_tokens_details: { cached_tokens: 50 }, output_tokens: 10 } });
  });
  const r = await anthropicMessages('model-test', {
    model: 'unused', max_tokens: 100, messages: [{ role: 'user', content: [
      { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: 'JVBERg==' } },
      { type: 'text', text: 'Extract the number.' },
    ] }], tools: [tool], tool_choice: { type: 'tool', name: tool.name },
  });
  assert.equal(r.status, 200);
  const result = await r.json();
  assert.deepEqual(result.content, [{ type: 'tool_use', id: 'c1', name: tool.name, input: { value: 42 } }]);
  assert.equal(result.stop_reason, 'tool_use');
  assert.deepEqual(result.usage, { input_tokens: 150, cache_read_input_tokens: 50, output_tokens: 10 });
});
