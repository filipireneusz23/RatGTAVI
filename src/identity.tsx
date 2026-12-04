import React from 'react';
import mascot from './brand/mascot.png';
import './ratgtavi.css';

export function Logo({className=''}:{className?:string}){
  return <div className={'rat-logo '+className} aria-label="RatGTAVI">
    <img src={mascot} alt=""/><span className="rat-word">RatGTA<b>VI</b></span>
  </div>;
}

export function Splash({stage,leaving}:{stage:number;leaving:boolean}){
  const messages=['Cargando configuración…','Detectando hardware…','Comprobando emuladores…','Preparando launcher…'];
  return <div className={'rat-splash'+(leaving?' leaving':'')}>
    <div className="rat-aura"/>
    <section><Logo/><progress value={stage+1} max={messages.length} aria-label="Inicialización"/>
      <p role="status">{messages[stage]}</p></section>
  </div>;
}
