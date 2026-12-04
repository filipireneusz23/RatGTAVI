import React from 'react';
import mascot from './brand/mascot.png';
import './ratgtavi.css';

type DevelopmentStage='ALPHA'|'BETA'|'ESTABLE';
export const developmentStage:DevelopmentStage='BETA';
export function StageBadge(){
  return <span className="stage-badge">{developmentStage}</span>;
}
const developmentMessages:Record<DevelopmentStage,string>={
  ALPHA:'RatGTAVI se encuentra actualmente en fase ALPHA.',
  BETA:'RatGTAVI se encuentra actualmente en fase BETA. Algunas funcionalidades pueden presentar errores, problemas de estabilidad o incompatibilidades. El programa está en desarrollo activo y recibe actualizaciones para mejorar su funcionamiento y experiencia de usuario.',
  ESTABLE:'RatGTAVI se encuentra actualmente en fase ESTABLE.'
};
export const developmentMessage=developmentMessages[developmentStage];

export function Logo({className='',showStage=false}:{className?:string;showStage?:boolean}){
  return <div className={'rat-logo '+className} aria-label="RatGTAVI">
    <img src={mascot} alt=""/><span className="rat-word">RatGTA<b>VI</b></span>{showStage&&<StageBadge/>}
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
