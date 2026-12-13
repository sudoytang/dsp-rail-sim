import { scanAtlas, type AtlasRequest, type AtlasMessage } from "./atlas";

const send = (message: AtlasMessage) => self.postMessage(message);
self.onmessage = ({ data }: MessageEvent<AtlasRequest>) => {
  try {
    const scan = scanAtlas(data);
    let step = scan.next();
    while (!step.done) {
      send({ progress: step.value });
      step = scan.next();
    }
    send({ sites: step.value });
  } catch (err) {
    send({ error: String(err) });
  }
};
