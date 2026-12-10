/**
 * Host-Star 토폴로지 WebRTC DataChannel 엔진 (실시간 아케이드 20Hz 초저지연 동기화)
 * - GAS를 시그널링 서버로 사용하며, 연결 실패/타임아웃 시 자동으로 GAS 델타 폴링 폴백 모드로 전환합니다.
 */

import { ICE_SERVERS, NET_CONFIG } from '../config.js';

export class RtcMesh {
  constructor({ mySlot, isHost, peerSlots, sendSignal, onData, onStatusChange }) {
    this.mySlot = mySlot;
    this.isHost = isHost;
    this.peerSlots = peerSlots;
    this.sendSignal = sendSignal;
    this.onData = onData;
    this.onStatusChange = onStatusChange || (() => {});

    this.peers = new Map(); // slot -> { pc, dc }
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
    const entry = { pc, dc: null };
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
      entry.dc = dc;
      dc.onopen = () => {
        if (this.closed) return;
        this._checkConnected();
      };
      dc.onmessage = (e) => {
        if (this.closed) return;
        try {
          const msg = JSON.parse(e.data);
          this.onData(remoteSlot, msg);
        } catch (_) {}
      };
      dc.onclose = () => this._checkHealth();
    };

    if (initiator) {
      const dc = pc.createDataChannel('game', { ordered: false, maxRetransmits: 0 });
      bindDc(dc);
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
    if (this.closed || !signal) return;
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
    for (const { dc } of this.peers.values()) {
      if (dc && dc.readyState === 'open') openCount++;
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
      for (const { dc } of this.peers.values()) {
        if (!dc || dc.readyState !== 'open') {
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
    this.onStatusChange('gas-fallback', reason);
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
    for (const { pc, dc } of this.peers.values()) {
      try { if (dc) dc.close(); } catch (_) {}
      try { pc.close(); } catch (_) {}
    }
    this.peers.clear();
  }
}
