/**
 * Vercel's Linux builder doesn't provide fakeroot. Unpack checksum-pinned
 * Debian 12 packages in the disposable build directory. They never enter
 * the client bundle and the host package manager is left untouched.
 */
import { execFileSync } from "node:child_process"
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { tmpdir } from "node:os"
import packages from "./host-tools.json" with { type: "json" }

// Debian .deb files are ar archives. Extract the one data member without
// requiring dpkg or binutils in the build environment.
function payload(file){
  if(file.toString("ascii",0,8)!=="!<arch>\n")throw Error("Invalid Debian ar archive")
  for(let p=8;p+60<=file.length;){
    const name=file.toString("ascii",p,p+16).trim()
    const size=Number(file.toString("ascii",p+48,p+58).trim())
    if(!Number.isSafeInteger(size)||size<0||p+60+size>file.length)throw Error("Invalid Debian ar member")
    if(name==="data.tar.xz")return file.subarray(p+60,p+60+size)
    p+=60+size+size%2
  }
  throw Error("Missing data.tar.xz in build tool package")
}

export async function buildTools(get){
  if(process.platform!=="linux"||process.arch!=="x64")
    throw Error("Use Linux x86-64 for the portable builder, or install fakeroot and e2fsprogs on Linux.")
  const root=await mkdtemp(join(resolve(tmpdir()),"dusk-tools-"))
  const files=await Promise.all(Object.entries(packages).map(([name,hash])=>
    get("https://deb.debian.org/debian/"+name,name.split("/").pop(),hash)))
  for(const file of files){
    execFileSync("tar",["-xJf","-","--no-same-owner","-C",root],{input:payload(await readFile(file))})
  }
  const bin=join(root,"bin")
  await mkdir(bin,{recursive:true})
  await writeFile(join(bin,"fakeroot"),`#!/bin/sh
exec "$DUSK_TOOLS/usr/bin/fakeroot-sysv" -l "$DUSK_TOOLS/usr/lib/x86_64-linux-gnu/libfakeroot/libfakeroot-sysv.so" -f "$DUSK_TOOLS/usr/bin/faked-sysv" -- "$@"
`,{mode:0o755})
  return {
    DUSK_TOOLS:root,
    PATH:[bin,join(root,"sbin"),process.env.PATH].join(":"),
    LD_LIBRARY_PATH:[join(root,"lib/x86_64-linux-gnu"),join(root,"usr/lib/x86_64-linux-gnu"),process.env.LD_LIBRARY_PATH].filter(Boolean).join(":"),
    MKE2FS_CONFIG:join(root,"etc/mke2fs.conf"),
  }
}
