/**
 * Host-Star 토폴로지 WebRTC DataChannel 엔진 (실시간 아케이드 20Hz 초저지연 동기화)
 * - 채널 2개: 'game'(위치처럼 최신 값만 중요한 것) / 'evt'(한 수·점수처럼 빠지면 안 되는 것, 순서 보장)
 * - GAS를 시그널링 서버로 사용하며, 연결 실패/타임아웃 시 자동으로 GAS 델타 폴링 폴백 모드로 전환합니다.
 */

import { ICE_SERVERS, NET_CONFIG } from '../config.js';

export class RtcMesh {
  constructor({ mySlot, isHost, peerSlots, sendSignal, onData, onEvent, onStatusChange }) {
    this.mySlot = mySlot;
    this.isHost = isHost;
    this.peerSlots = peerSlots;
    this.sendSignal = sendSignal;
    this.onData = onData;
    this.onEvent = onEvent || (() => {});
    this.onStatusChange = onStatusChange || (() => {});

    this.peers = new Map(); // slot -> { pc, dc, ec }
    this.mode = 'connecting'; // 'connecting' | 'webrtc' | 'gas-fallback'
    this.closed = false;
    this.timeoutId = null;
  }

  start() {
    if (typeof RTCPeerConnection === 'undefined' || this.peerSlots.length === 0) {
      this._fallback('WebRTC 미지원 환경');
      return;
    }

    this.timeoutId = setTimeout(() => {
      if (!this.closed && this.mode === 'connecting') {
        this._fallback('WebRTC 연결 시간 초과 -> GAS 폴백 전환');
      }
    }, NET_CONFIG.RTC_TIMEOUT_MS);

    if (this.isHost) {
      for (const peerSlot of this.peerSlots) {
        this._createPeer(peerSlot, true);
      }
    }
  }

  _createPeer(remoteSlot, initiator) {
    if (this.closed) return null;
    if (this.peers.has(remoteSlot)) return this.peers.get(remoteSlot);

    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    const entry = { pc, dc: null, ec: null };
    this.peers.set(remoteSlot, entry);

    pc.onicecandidate = (e) => {
      if (e.candidate && !this.closed) {
        this.sendSignal(remoteSlot, { kind: 'ice', candidate: e.candidate });
      }
    };

    pc.onconnectionstatechange = () => {
      if (this.closed) return;
      if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
        this._checkHealth();
      }
    };

    const bindDc = (dc) => {
      const reliable = dc.label === 'evt';
      entry[reliable ? 'ec' : 'dc'] = dc;
      dc.onopen = () => {
        if (this.closed) return;
        this._checkConnected();
      };
      dc.onmessage = (e) => {
        if (this.closed) return;
        let msg;
        try { msg = JSON.parse(e.data); } catch (_) { return; }
        if (reliable) this._receiveEvent(remoteSlot, msg);
        else this.onData(remoteSlot, msg);
      };
      dc.onclose = () => this._checkHealth();
      if (dc.readyState === 'open') this._checkConnected();
    };

    if (initiator) {
      const dc = pc.createDataChannel('game', { ordered: false, maxRetransmits: 0 });
      bindDc(dc);
      bindDc(pc.createDataChannel('evt', { ordered: true }));
      pc.createOffer()
        .then((offer) => pc.setLocalDescription(offer))
        .then(() => {
          if (!this.closed) {
            this.sendSignal(remoteSlot, { kind: 'offer', sdp: pc.localDescription });
          }
        })
        .catch(() => this._fallback('Offer 생성 실패'));
    } else {
      pc.ondatachannel = (e) => bindDc(e.channel);
    }

    return entry;
  }

  async handleSignal(fromSlot, signal) {
    if (this.closed || this.mode === 'gas-fallback' || !signal) return;
    try {
      if (signal.kind === 'offer') {
        const entry = this._createPeer(fromSlot, false);
        if (!entry) return;
        await entry.pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
        const answer = await entry.pc.createAnswer();
        await entry.pc.setLocalDescription(answer);
        this.sendSignal(fromSlot, { kind: 'answer', sdp: entry.pc.localDescription });
      } else if (signal.kind === 'answer') {
        const entry = this.peers.get(fromSlot);
        if (entry) {
          await entry.pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
        }
      } else if (signal.kind === 'ice') {
        const entry = this.peers.get(fromSlot) || this._createPeer(fromSlot, false);
        if (entry && signal.candidate) {
          await entry.pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
        }
      }
    } catch (_) {
      // Ignore transient ICE errors; timeout handles fallback cleanly
    }
  }

  _checkConnected() {
    let openCount = 0;
    for (const { dc, ec } of this.peers.values()) {
      if (dc?.readyState === 'open' && ec?.readyState === 'open') openCount++;
    }
    if (openCount >= this.peerSlots.length && this.mode !== 'webrtc') {
      this.mode = 'webrtc';
      if (this.timeoutId) {
        clearTimeout(this.timeoutId);
        this.timeoutId = null;
      }
      this.onStatusChange('webrtc');
    }
  }

  _checkHealth() {
    if (this.mode === 'webrtc') {
      for (const { dc, ec } of this.peers.values()) {
        if (dc?.readyState !== 'open' || ec?.readyState !== 'open') {
          this._fallback('WebRTC 채널 끊김 -> 폴백');
          return;
        }
      }
    }
  }

  _fallback(reason) {
    if (this.closed || this.mode === 'gas-fallback') return;
    this.mode = 'gas-fallback';
    if (this.timeoutId) {
      clearTimeout(this.timeoutId);
      this.timeoutId = null;
    }
    // 한쪽만 끊긴 줄 모르고 계속 보내는 일이 없도록 모두 닫는다.
    this._closePeers();
    this.onStatusChange('gas-fallback', reason);
  }

  _closePeers() {
    const list = [...this.peers.values()];
    this.peers.clear();
    for (const { pc, dc, ec } of list) {
      for (const ch of [dc, ec]) {
        if (!ch) continue;
        ch.onclose = null;
        try { ch.close(); } catch (_) {}
      }
      try { pc.close(); } catch (_) {}
    }
  }

  /** 게스트끼리는 직접 연결되어 있지 않으므로 방장이 다른 게스트에게 전달한다. */
  _receiveEvent(remoteSlot, msg) {
    const from = this.isHost ? remoteSlot : (msg.from || remoteSlot);
    if (this.isHost) this._broadcastEvent({ from, payload: msg.payload }, remoteSlot);
    this.onEvent(from, msg.payload);
  }

  _broadcastEvent(msg, exceptSlot = null) {
    const raw = JSON.stringify(msg);
    let ok = true;
    for (const [slot, { ec }] of this.peers.entries()) {
      if (slot === exceptSlot) continue;
      try {
        if (ec?.readyState !== 'open') throw new Error('closed');
        ec.send(raw);
      } catch (_) {
        ok = false;
      }
    }
    return ok;
  }

  sendEvent(payload) {
    if (this.mode !== 'webrtc' || this.closed) return false;
    return this._broadcastEvent({ from: this.mySlot, payload });
  }

  send(payload, targetSlot = null) {
    if (this.mode !== 'webrtc' || this.closed) return false;
    const raw = JSON.stringify(payload);
    let sent = false;
    for (const [slot, { dc }] of this.peers.entries()) {
      if (targetSlot && slot !== targetSlot) continue;
      if (dc && dc.readyState === 'open') {
        try {
          dc.send(raw);
          sent = true;
        } catch (_) {}
      }
    }
    return sent;
  }

  close() {
    this.closed = true;
    if (this.timeoutId) {
      clearTimeout(this.timeoutId);
      this.timeoutId = null;
    }
    this._closePeers();
  }
}
