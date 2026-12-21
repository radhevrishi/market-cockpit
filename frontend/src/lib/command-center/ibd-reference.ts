// The undated @equitydd image the owner supplied, in its printed order. This reference
// is independent of the ranking engine and never participates in live selection.
const groups = {
  sec: 'Computer Sftwr-Security', home: 'Hsehold-Appliances/Wares', biotech: 'Medical-Profitable Biotech',
  pay: 'Finance-CrdtCard/PmtPr', ads: 'Comml Svcs-Advertising', tech: 'Computer-Tech Services',
  services: 'Medical-Services', net: 'Computer-Networking', hardware: 'Computer-Hardware/Perip',
  internet: 'Internet-Network Sttms', database: 'Computer Sftwr-Database', apparel: 'Retail-Apparel/Shoes/Acc',
  enterprise: 'Comp Sftwr-Enterprise', med: 'Medical-Systems', insurance: 'Insurance',
  finance: 'Financial Svcs-Specialty', leis: 'Leisure-Services', research: 'Medical-Research',
  consulting: 'Comml Svcs-Consulting', build: 'Building-Construction Products', safety: 'Security/Sfty',
  pack: 'Containers/Packaging', clothes: 'Apparel-Clothing & Shoes', toys: 'Leisure-Products', products: 'Medical-Products',
} as const;
const printed: ReadonlyArray<readonly [string, keyof typeof groups, number]> = [
  ['TENB','sec',99], ['SN','home',99], ['ETON','biotech',99], ['PAYS','pay',98], ['MGNI','ads',98],
  ['QLYS','sec',98], ['GDYN','tech',99], ['CDNA','services',99], ['RDWR','net',98], ['PANW','sec',98],
  ['VCEL','biotech',98], ['S','sec',99], ['SEZL','pay',97], ['PGNY','services',97], ['GCT','tech',97],
  ['P','hardware',98], ['ZS','sec',97], ['ATEN','internet',98], ['BB','sec',99], ['RELY','pay',96],
  ['CVLT','database',96], ['ANF','apparel',97], ['AMPL','enterprise',98], ['REGN','biotech',96], ['EXTR','net',96],
  ['ONC','biotech',96], ['HAE','med',97], ['PLMR','insurance',95], ['FROG','enterprise',98], ['CBOE','finance',95],
  ['CPAY','finance',95], ['OSW','leis',96], ['QNST','ads',96], ['AZTA','research',98], ['KNSA','biotech',98],
  ['EXEL','biotech',95], ['BOX','database',97], ['APPN','enterprise',98], ['EXPO','consulting',95], ['MOD','build',94],
  ['ALRM','safety',94], ['UFPT','pack',95], ['CRAI','consulting',94], ['ARGX','biotech',93], ['FIGS','clothes',98],
  ['HAS','toys',93], ['RPRX','biotech',94], ['LIVN','products',95], ['FLYW','pay',96], ['GMAB','biotech',98],
];

export const IBD_REFERENCE = printed.map(([ticker, industry, rs], index) => ({
  ticker, industry: groups[industry], rs, rank: index + 1,
}));
