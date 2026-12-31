const sites=new Set(["youtube.com","www.youtube.com","m.youtube.com","music.youtube.com","youtu.be","www.youtu.be","youtube-nocookie.com","www.youtube-nocookie.com"])
const videoID=/^[A-Za-z0-9_-]{11}$/
const listID=/^[A-Za-z0-9_-]{10,100}$/
function seconds(value:string){
  const t=/^(?:(\d{1,3})h)?(?:(\d{1,4})m)?(?:(\d{1,6})s?)?$/i.exec(value)
  if(!t)return 0
  return Number(t[1]??0)*3600+Number(t[2]??0)*60+Number(t[3]??0)
}

// Full YouTube pages require a top-level browser. Only fixed player routes,
// IDs and a start offset may enter the separate, provider-specific iframe.
export function youtubeTarget(raw:string){
  let url:URL
  try{url=new URL(raw)}catch{return null}
  if(!sites.has(url.hostname.replace(/\.$/,""))||url.port||url.username||url.password||!/^https?:$/.test(url.protocol))return null
  const path=url.pathname.split("/").slice(1)
  const video=url.hostname.endsWith("youtu.be")?path[0]:
    path[0]==="watch"?url.searchParams.get("v"):["shorts","embed","live","v"].includes(path[0]??"")?path[1]:undefined
  const list=url.searchParams.get("list")??""
  const playlist=path[0]==="playlist"||url.pathname==="/embed/videoseries"
  if(!(video&&videoID.test(video)&&!playlist)&&!(playlist&&listID.test(list)))return {player:null}
  const embed=new URL("https://www.youtube-nocookie.com/embed/"+(playlist?"videoseries":video))
  if(listID.test(list))embed.searchParams.set("list",list)
  const start=seconds(url.searchParams.get("t")??url.searchParams.get("start")??url.hash.replace(/^#t=/,""))
  if(start>0)embed.searchParams.set("start",String(start))
  embed.searchParams.set("playsinline","1")
  return {player:embed.href}
}
