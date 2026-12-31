// File names, image identities and lengths match the pinned unkernel release.
const media = (name: string) => new URL("/os/linux/" + name, location.origin)
export const kernelUrl = media("unkernel-up.wasm.gz")
export const kernelSmpUrl = media("unkernel-smp.wasm.gz")
export const glUrl = media("virgl.mjs")
export const vkShaderUrl = media("kwvk-naga.wasm")
export const distros = [
  {name: "debian", url: media("debian.erofs").href, size: 77791232, imageId: "debian-13.7-f690ed220a14dcec"},
  {name: "alpine", url: media("alpine.erofs").href, size: 4046848, imageId: "alpine-3.24.4-7709c4a26075de90"},
]
