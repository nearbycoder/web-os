import type { ReactNode } from "react"

// Each glyph is drawn on a 32×32 grid. Insets are deliberately irregular
// so the silhouettes stay distinct on the dock and at small sizes.
const rim = "#17142f"
const shell = "M6 2h20v1h2v2h2v22h-2v2h-2v1H6v-1H4v-2H2V5h2V3h2z"
const face = "M6 4h20v1h2v20h-2v2H6v-2H4V5h2z"
const inner = "M7 6h18v1h1v16h-1v1H7v-1H6V7h1z"
function tile(shade:string,mid:string,light:string,inside?:string) {
  return <>
    <path d={shell} fill={rim}/>
    <path d="M6 3h20v1h2v2h1v20h-2v2h-2v1H7v-1H5v-2H3V6h1V4h2z" fill={shade}/>
    <path d={face} fill={mid}/>
    <path d="M6 3h20v1h2v1H6v1H5v15H4V6h1V4h1z" fill={light}/>
    {inside&&<path d={inner} fill={inside}/>}
  </>
}
const folder = <>
  <path d="M4 4h9v1h2v2h13v1h2v2h1v16h-2v2H3v-1H1V6h1V5h2z" fill={rim}/>
  <path d="M3 6h10v1h1v2h14v1h1v14H3z" fill="#3e66b2"/>
  <path d="M3 6h9v1h2v2h14v1H3z" fill="#80ccfe"/>
  <path d="M5 11h22v9H5z" fill="#a7d5ff"/>
  <path d="M7 9h17v1h2v7H7z" fill="#f3f3ff"/>
  <path d="M1 13h14v-1h2v-1h13v1h1v7h-1v7h-2v2H4v-1H2v-3H1z" fill={rim}/>
  <path d="M2 14h14v-1h2v-1h11v1h1v6h-1v6h-2v2H4v-1H3v-6H2z" fill="#559fff"/>
  <path d="M2 14h14v-1h2v-1h11v1h1v1H18v1h-2v1H4v6H3v-3H2z" fill="#9de1ff"/>
  <path d="M4 24h23v-1h1v2h-1v1H4z" fill="#4383ec"/>
  <path d="M20 21h6v2h-6z" fill="#a5dcff"/>
</>
const icon:Record<string,ReactNode> = {
  files:folder,
  switchblade:<>
    {tile("#474274","#6959d7","#dcbaff","#211e3c")}
    <path d="M9 8h13v2h-2v2h-2v2h5v2h-2v2h-2v2h-2v2h-2v2h-4v-2h2v-2h2v-2H9v-2h2v-2h2v-2H9z" fill="#88e2fe"/>
    <path d="M9 8h13v2h-2v2h-2v2h-3v2H9v-1h2v-2h2v-2H9z" fill="#fbf3ff"/>
    <path d="M9 18h6v2h-2v2H9z" fill="#b5a1ff"/>
  </>,
  web:<>
    <path d="M11 1h10v1h3v2h3v2h2v3h1v3h1v8h-1v3h-2v3h-2v2h-3v2h-3v1h-8v-1H9v-1H6v-2H4v-3H2v-3H1V11h1V8h2V6h2V4h3V2h2z" fill={rim}/>
    <path d="M11 3h10v1h3v2h2v2h2v4h1v8h-1v3h-2v2h-2v2h-3v1h-2v1h-7v-1H9v-2H7v-1H6v-2H4v-3H3v-9h1V9h2V7h2V5h3z" fill="#396ce0"/>
    <path d="M11 3h10v1h2v2h2v3h2v9h-2v4h-3v2H10v-1H6v-2H4v-3H3v-7h1V9h2V7h2V5h3z" fill="#36aff9"/>
    <path d="M11 4h7v2h-2v2h-4v2h-2v2h3v3h4v2h2v3h-2v2h-2v3h-2v-3h-1v-4h-2v-2H7v-2H5v-4h2V8h2V6h2zM24 7h2v2h2v4h-3v3h-2v3h-3v-4h-2v-4h3v-1h3z" fill="#90eb8b"/>
    <path d="M7 8h3V6h2V5h4v2h-3v2h-3v2H7zM4 12h2v2H4zM18 5h3v2h-3zM21 12h4v2h-4z" fill="#e2ffda"/>
    <path d="M26 14h3v6h-1v3h-2v2h-2v2h-3v1h-2v1h-6v-2h5v-2h3v-1h3v-3h2z" fill="#3e4bb4"/>
    <path d="M24 19h2v2h-2v2h-2v-3h2z" fill="#6ad38d"/>
  </>,
  install:<>
    {tile("#973d6d","#ea688c","#ffb4b0","#482746")}
    <path d="M14 7h4v7h4v2h-2v2h-2v2h-4v-2h-2v-2h-2v-2h4zM8 20h2v2h12v-2h2v4H8z" fill="#ffe2a8"/>
    <path d="M14 7h3v9h-3zM10 14h4v2h-4zM8 20h2v2H8z" fill="#fff3dd"/>
  </>,
  apps:<>
    {tile("#594597","#9571ea","#d4b9ff")}
    {[0,1,2].flatMap(x=>[0,1,2].map(y=><g key={x*3+y} transform={`translate(${8+6*x} ${7+6*y})`}>
      <path d="M0 1h4v4H0z" fill="#6248aa"/>
      <path d="M0 0h4v4H0z" fill={x===1&&y===1?"#ffe693":"#fff4f8"}/>
    </g>))}
  </>,
  terminal:<>
    {tile("#44435f","#7b83af","#cbd2f1","#121a32")}
    <path d="M7 7h18v1H8v15H7z" fill="#323956"/>
    <path d="M9 10h2v2h2v2h2v3h-2v2h-2v2H9v-3h2v-2h2v-1h-2v-2H9zM16 19h7v2h-7z" fill="#89fbc2"/>
    <path d="M16 19h7v2h-7z" fill="#d5fcec"/>
  </>,
  packages:<>
    <path d="M9 2h14v1h3v2h2v2h2v2h1v17h-2v2h-2v1H5v-1H3v-2H1V9h1V7h2V5h2V3h3z" fill={rim}/>
    <path d="M9 4h14v1h2v2h2v2h2v16h-2v2H5v-2H3V9h2V7h2V5h2z" fill="#f68052"/>
    <path d="M9 4h14v1h2v2h2v2H5V7h2V5h2z" fill="#ffcc76"/>
    <path d="M14 4h4v6h-4z" fill="#ffe2a5"/>
    <path d="M3 10h26v2H3zM23 12h6v13h-2v2H5v-2h18z" fill="#db5147"/>
    <path d="M3 10h20v1H3zM3 12h2v11H3z" fill="#ffb679"/>
    <path d="M12 13h4v5h3v2h-2v2h-2v2h-2v-2h-2v-2H9v-2h3z" fill="#fff3ca"/>
  </>,
  editor:<>
    <path d="M5 2h17v2h2v2h2v2h1v21H5v-1H4V3h1z" fill={rim}/>
    <path d="M6 4h15v5h4v18H6z" fill="#ffefcc"/>
    <path d="M6 4h15v4H6zM6 8h2v16H6z" fill="#ffffec"/>
    <path d="M21 4h1v2h2v2h-3zM6 25h19v2H6z" fill="#efc594"/>
    <path d="M9 10h11v2H9zM9 15h11v2H9zM9 20h7v2H9z" fill="#8492b7"/>
    <g transform="rotate(37 23 19)">
      <path d="M19 6h8v18h-1v2h-1v2h-1v2h-2v-2h-1v-2h-1v-2h-1z" fill={rim}/>
      <path d="M20 8h6v15h-6z" fill="#f49b36"/>
      <path d="M20 8h3v15h-3z" fill="#ffdc5e"/>
      <path d="M20 7h6v4h-6z" fill="#ff697c"/>
      <path d="M20 11h6v2h-6z" fill="#a1aff3"/>
      <path d="M21 23h4v2h-1v1h-2v-1h-1z" fill="#ffe7ad"/>
    </g>
  </>,
  system:<>
    {tile("#256c71","#4bbbb2","#b7f3e3","#142f46")}
    <path d="M11 7h1v16h-1zM16 7h1v16h-1zM21 7h1v16h-1zM7 11h18v1H7zM7 16h18v1H7zM7 21h18v1H7z" fill="#22415a"/>
    <path d="M6 16h5v-3h2V9h2v4h1v3h1v3h1v-3h1v-2h2v2h5v2h-6v2h-1v2h-3v-2h-1v-3h-1v-3h-1v2h-1v2H6z" fill="#76ffab"/>
  </>,
  blood:<>
    <path d="M15 1h2v2h2v3h2v3h2v2h2v3h2v3h1v7h-2v3h-3v2h-3v1h-8v-1H9v-2H6v-3H4v-7h1v-3h2v-3h2V9h2V6h2V3h2z" fill={rim}/>
    <path d="M15 4h2v3h2v3h2v2h2v3h2v3h1v5h-2v3h-3v1h-2v1h-7v-1h-2v-2H8v-2H6v-6h1v-2h2v-3h2v-2h2V7h2z" fill="#ff415f"/>
    <path d="M17 8h2v3h2v2h2v3h2v3h1v4h-2v2h-2v2h-3v1h-7v-1h-2v-2h6v-1h3v-3h2v-4h-1v-3h-2v-3h-1z" fill="#d22256"/>
    <path d="M6 17h2v-3h2v-3h2V9h2V6h2v6h-2v3h-2v4h-2v4H8v-1H6z" fill="#ff7776"/>
    <path d="M9 16h2v-2h2v3h-2v3H9zM13 11h2v2h-2z" fill="#ffdfc6"/>
    <path d="M12 26h7v-1h3v-2h2v-4h2v4h-2v3h-3v1h-2v1h-7z" fill="#97204e"/>
  </>,
  settings:<>
    <path d="M12 1h8v4h3V3h3v2h2v2h1v3h-2v2h4v8h-4v2h2v4h-2v2h-2v1h-3v-2h-2v4h-8v-4h-2v2H7v-1H5v-2H3v-4h2v-2H1v-8h4v-2H3V7h1V5h2V3h3v2h3z" fill={rim}/>
    <path d="M13 3h6v4h4V6h2v1h2v3h-2v4h4v5h-4v4h2v2h-2v2h-3v-2h-3v4h-6v-4H9v2H7v-2H5v-3h2v-3H3v-5h4v-4H5V7h2V6h2v1h4z" fill="#9298bd"/>
    <path d="M13 3h6v4h4V6h2v1h2v2h-7v1h-8v2h-2v3H8v3H3v-4h4v-4H5V7h2V6h2v1h4z" fill="#d5d8ef"/>
    <path d="M13 9h6v1h2v2h2v8h-2v2h-2v1h-6v-1h-2v-2H9v-8h2v-2h2z" fill="#55597e"/>
    <path d="M14 11h4v1h2v2h1v4h-1v2h-2v1h-4v-1h-2v-2h-1v-4h1v-2h2z" fill={rim}/>
    <path d="M14 13h4v1h1v4h-1v1h-4v-1h-1v-4h1z" fill="#8189ae"/>
  </>,
  welcome:<>
    <path d="M5 1h16v2h2v2h2v2h2v23H5z" fill={rim}/>
    <path d="M7 3h13v6h5v19H7z" fill="#e4e5ff"/>
    <path d="M7 3h12v3H9v19H7z" fill="white"/>
    <path d="M19 3h2v2h2v2h2v2h-6zM7 26h18v2H7z" fill="#8998d1"/>
    <path d="M10 11h12v2H10zM10 15h12v2H10zM10 19h8v2h-8z" fill="#7885b6"/>
  </>,
  access:<>
    {tile("#45405c","#272943","#aaa7c0")}
    {[0,1,2].flatMap(y=>[0,1,2].map(x=><rect key={x*3+y} x={x*6+8} y={y*6+7} width="4" height="4" rx="1"
      fill={y===1||x===1&&y===2?"white":"#646580"}/>))}
  </>,
  guide:<>
    <path d="M6 3h21v26H6v-1H4v-2H3V6h1V4h2z" fill={rim}/>
    <path d="M6 5h19v16H6zM5 7h2v16H5z" fill="#995bdd"/>
    <path d="M7 5h2v16H7zM10 5h15v2H10z" fill="#e199fa"/>
    <path d="M13 10h9v2h-9zM13 14h6v2h-6zM6 23h19v4H6z" fill="#ffe9d6"/>
    <path d="M10 24h4v7l-2-2-2 2z" fill="#ff6f81"/>
  </>,
}
export const hasPixel=(id:string)=>Object.hasOwn(icon,id)
export function Pixel({id,size=48}:{id:string;size?:number}) {
  return <svg className="dusk-pixel" viewBox="0 0 32 32" width={size} height={size} aria-hidden="true" shapeRendering="crispEdges">{icon[id]??icon.apps}</svg>
}
