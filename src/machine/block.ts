// WebPod channel ABI v1, inline virtio-blk requests. Lengths are little-endian.
// The guest is untrusted. Never seek, allocate or copy from an unchecked header.
export const MAX_TRANSFER = 256 * 1024

export interface Device {
  getSize(): number
  read(buffer: Uint8Array<ArrayBuffer>, opts: {at: number}): number | Promise<number>
  write(buffer: Uint8Array<ArrayBuffer>, opts: {at: number}): number | Promise<number>
  discard?(at:number,size:number): Promise<void>
  flush(): void | Promise<void>
  close(): void | Promise<void>
}

export async function request(disk: Device, msg: Uint8Array<ArrayBuffer>, error: (e: unknown) => void): Promise<Uint8Array<ArrayBuffer>> {
  const view = new DataView(msg.buffer, msg.byteOffset, msg.byteLength)
  const id = msg.length >= 4 ? view.getUint32(0, true) : 0
  function reply(status: number, size = 0) {
    const data = new Uint8Array(12 + size)
    const header = new DataView(data.buffer)
    header.setUint32(0, id, true)
    header.setUint8(4, status)
    header.setUint32(8, size, true)
    return data
  }
  if (msg.length < 24 || msg[5] !== 0) return reply(1)
  const op = msg[4]!, len = view.getUint32(16, true)
  const at = Number(view.getBigUint64(8, true)) * 512
  if (msg.length !== 24 + (op === 1 ? len : 0)) return reply(1)
  try {
    if (op === 4 && !len) { await disk.flush(); return reply(0) }
    if (op === 8 && !len) {
      const data = reply(0, 20)
      data.set(new TextEncoder().encode("dusk-blood"), 12)
      return data
    }
    if (![0,1,11,13].includes(op)) return reply(2)
    const size = (op === 11 || op === 13) ? len * 512 : len
    if (!Number.isSafeInteger(at) || size % 512 || !size || at + size > disk.getSize()) return reply(1)
    if (op < 2 && size > MAX_TRANSFER) return reply(1)
    if (op === 0) {
      const result = reply(0,size)
      if (await disk.read(result.subarray(12),{at}) !== size) throw Error("Short disk read")
      return result
    }
    // Discard is a hint. This device does not advertise read-zero-after-discard.
    if (op === 1 && await disk.write(msg.subarray(24), {at}) !== size) throw Error("Short disk write")
    if (op === 11) await disk.discard?.(at,size)
    if (op === 13) {
      const zeros = new Uint8Array(Math.min(size,MAX_TRANSFER))
      for (let pos = 0; pos < size; pos += MAX_TRANSFER) {
        const bytes = zeros.subarray(0, size - pos)
        if (await disk.write(bytes, {at:at+pos}) !== bytes.length) throw Error("Short disk write")
      }
    }
    return reply(0)
  } catch(e) {
    error(e)
    return reply(1)
  }
}
