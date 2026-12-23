// Web build of the provider engine's WebRTC imports. A browser can view and edit a phone device but is
// never its streaming source (the engine refuses to assign one), so these only need to type-check and
// load; the browser's own WebRTC globals stand in.
const g = globalThis as any;
export const mediaDevices: any = g.navigator?.mediaDevices ?? { enumerateDevices: async () => [] };
export const MediaStream: any = g.MediaStream;
export const RTCIceCandidate: any = g.RTCIceCandidate;
export const RTCPeerConnection: any = g.RTCPeerConnection;
export const RTCSessionDescription: any = g.RTCSessionDescription;
