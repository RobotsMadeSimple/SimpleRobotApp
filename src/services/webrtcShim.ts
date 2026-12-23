// Native WebRTC for the phone provider engine. On web (webrtcShim.web.ts) a browser only views and
// edits a phone device's settings — it never streams — so the native module isn't bundled there.
export {
  mediaDevices, MediaStream, RTCIceCandidate, RTCPeerConnection, RTCSessionDescription,
} from "react-native-webrtc";
