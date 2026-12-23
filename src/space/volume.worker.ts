import { raise } from './volume'

/** Raising a picture takes up to a second, so it happens here, where it can't hold up the page. */
const here = self as unknown as { onmessage: (e: MessageEvent<{ id: number; job: Parameters<typeof raise> }>) => void; postMessage(message: unknown, transfer: Transferable[]): void }
here.onmessage = ({ data: { id, job } }) => {
  const cloud = raise(...job)
  here.postMessage({ id, cloud }, [cloud.at.buffer, cloud.colour.buffer, cloud.size.buffer, ...(cloud.face ? [cloud.face.rgba.buffer] : []), ...(cloud.sheets ? [cloud.sheets.depth.buffer, cloud.sheets.share.buffer] : [])])
}
