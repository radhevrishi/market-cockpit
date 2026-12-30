'use client';
import {Component,type ReactNode} from 'react';
export default class ReviewBoundary extends Component<{label:string;children:ReactNode}> {
 state={failed:false};
 static getDerivedStateFromError(){return {failed:true}}
 render(){return this.state.failed?<div role="alert">{this.props.label} unavailable. <button onClick={()=>this.setState({failed:false})}>Retry</button></div>:this.props.children}
}
