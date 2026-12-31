// True-colour half blocks give the terminal a small pixel landscape without
// relying on image protocols. The text is still selectable in the console.
const off = "\x1b[0m"
const colors = ["#ff809d","#ffa37d","#ffda88","#96e8c0","#71dafe","#9da9ff","#bf9bff","#f1a4e1"]
const rgb = (hex:string) => hex.slice(1).match(/../g)!.map(v=>parseInt(v,16)).join(";")
const ink = (hex:string) => "\x1b[38;2;"+rgb(hex)+"m"
const accent = ink("#ffac99")
const muted = ink("#8f92b7")
const strong = "\x1b[1m"
const W = 27
const painting = [
  "..............L............",
  ".....l.......LLL.....p.....",
  "..............L............",
  "..........AAAAAAA.......l..",
  "..P.....AAAAAAAAAAA........",
  ".PPP...BBBBBBBBBBBBB.......",
  "..P...BBBBBBBBBBBBBBB......",
  "......CCCCCCCCCCCCCCC..p...",
  "..PPPPPPPPPCCCCCCCCCCC.....",
  ".....DDDDDDDDDDDDDDDDD.....",
  ".....DDDDDDDDDDDDLLLLLLLL..",
  ".....EEEEEEEEEEEEEEEEEE....",
  "...PPPPPPPPEEEEEEEEEEEE....",
  "....PFFFFFFFFFFFFFFFFFF....",
  "...PPPYFFFFFFFFFFYYFFFFP...",
  "..PPPPPYFFFFYFFFYMMYYFPPP..",
  ".PPPPPPPYYFYMYFYMNNMMPPPPP.",
  "...PPPPNNNYMMMYMNNNNNPPPP..",
  "..PPPPPPNNNNNNNNNNNNPPPPPP.",
  "PPPPPPPPPPNNNNNNNNPPPPPPPPP",
  "....MMMMMMCCCCCCCDDDMMM....",
  "..YYYYYYYYYYYBBBBBBBBYY....",
  "......MMMMMDDDDDDMMMMM.....",
  ".........YYYYYYYYY.........",
]
const pigments:Record<string,string> = {
  L:"fff6d2",l:"f7dbeb",p:"ff8fbb",P:"9f87ff",A:"fff2bd",B:"ffdf99",
  C:"ffc478",D:"ff956a",E:"ff7880",F:"eb5683",Y:"b465af",M:"8b62c1",N:"6353ac",
}
function paint() {
  const rows:string[] = []
  for (let y=0;y<painting.length;y+=2) {
    let line=""
    for (let x=0;x<W;x++) {
      const a=pigments[painting[y]![x]!],b=pigments[painting[y+1]![x]!]
      if (!a && !b) line+=" "
      else if(a&&b&&a!==b) line+=ink("#"+a)+"\x1b[48;2;"+rgb("#"+b)+"m▀"+off
      else line+=ink("#"+(a||b))+(a&&b?"█":a?"▀":"▄")+off
    }
    rows.push(line)
  }
  return rows
}
const art=paint()
type Login = {
  cols:number; rows:number; guest:string; cpus:number; memory:number
  disk:{size:number;saved:boolean}|null; kernel:string
}
export function login({cols,rows,guest,cpus,memory,disk,kernel}:Login) {
  const distro = guest==="debian"?"Debian 13":guest==="alpine"?"Alpine 3.24":"Base Linux"
  const label = (text:string,value:string)=>ink("#c4a3ff")+text.padEnd(9)+off+value
  const size = (mib:number)=>mib%1024===0?(mib/1024)+" GiB":mib+" MiB"
  const info=[
    strong+accent+"Dusk"+off+strong+" OS"+off+muted+"  /  "+off+"unkernel",
    muted+"─────────────────────"+off,
    label("Distro",distro+"  "+muted+"aarch64"+off),
    label("Kernel","Linux "+kernel),
    label("Runtime","WebAssembly"),
    label("CPU",cpus+" virtual core"+(cpus===1?"":"s")),
    label("Memory",size(memory)),
    label("Disk",disk?size(disk.size/1048576)+(disk.saved?" · persistent":" · temporary"):"Temporary"),
    "",
    colors.map(color=>ink(color)+"██").join("")+off,
  ]
  if (rows<13||cols<36) return " "+strong+accent+"Dusk OS"+off+"  "+distro+"\r\n"
  const full = cols>=67 && rows>=18
  const lines=full ? art.map((row,i)=>"  "+row+"     "+(info[i-1]??"")) : info.map(text=>" "+text)
  return "\r\n"+lines.join("\r\n")+"\r\n"
}
