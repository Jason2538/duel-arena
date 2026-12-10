/**
 * 전체 랭킹 & 최근 전적 컨트롤러
 * - 전체/2인/3인/4인 탭 및 정렬 탭 전환 시마다 최신 서버/로컬 데이터 즉시 새로고침
 * - 인원수별 전적(승/판수/승률) 정확히 표시
 */

import { GAME_BY_ID } from '../games/catalog.js';
import { qs, qsa, el, escapeHtml } from '../utils/dom.js';
import { sound } from '../utils/sound.js';

export class RankingController {
  constructor({ network }) {
    this.network = network;
    this.filter = 'all';
    this.sortBy = 'rating';
    this._reqSeq = 0;

    this.podiumEl = qs('#ranking-podium');
    this.myRankEl = qs('#ranking-my-card');
    this.updatedAtEl = qs('#ranking-updated-at');
    this.tableBodyEl = qs('#ranking-table-body');
    this.matchesBodyEl = qs('#ranking-matches-body');

    this._bindEvents();
  }

  _bindEvents() {
    qsa('[data-rank-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.play('click');
        this.filter = btn.dataset.rankFilter;
        qsa('[data-rank-filter]').forEach((b) => b.classList.toggle('active', b === btn));
        this.refresh();
      });
    });

    qsa('[data-rank-sort]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.play('click');
        this.sortBy = btn.dataset.rankSort;
        qsa('[data-rank-sort]').forEach((b) => b.classList.toggle('active', b === btn));
        this.refresh();
      });
    });

    qs('#btn-refresh-rankings')?.addEventListener('click', () => {
      sound.play('click');
      this.refresh();
    });
  }

  async refresh() {
    const seq = ++this._reqSeq;
    const filter = this.filter;
    const sortBy = this.sortBy;
    if (this.updatedAtEl) {
      this.updatedAtEl.textContent = '불러오는 중...';
    }

    const res = await this.network.getRankings({
      filter,
      sortBy,
      limit: 50
    });
    if (seq !== this._reqSeq || !res.ok) return;

    if (this.updatedAtEl) {
      const nowStr = new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      const label = filter === 'all' ? '전체' : `${filter}인`;
      this.updatedAtEl.textContent = `${label} 기준 갱신 (${nowStr})`;
    }

    this._renderMyRank(res.myRank, res.myEntry, res.totalRanked);
    this._renderPodium(res.rankings || []);
    this._renderTable(res.rankings || []);
    this._renderMatches(res.recentMatches || []);
  }

  _renderMyRank(rank, entry, total) {
    if (!this.myRankEl) return;
    if (!entry) {
      this.myRankEl.textContent = this.network.isLocalMode
        ? '비회원 상태입니다. 로그인 후 대전하거나 AI 학습 대전을 완료하면 내 순위가 기록됩니다.'
        : '비회원 상태입니다. 로그인한 회원끼리 대결하면 내 순위가 기록됩니다.';
      return;
    }
    const wins = entry.filterWins ?? entry.wins ?? 0;
    const games = entry.filterGames ?? entry.gamesPlayed ?? 0;
    const winRate = entry.filterWinRate ?? (games > 0 ? Math.round((wins / games) * 100) : 0);
    const losses = Math.max(0, games - wins);
    this.myRankEl.innerHTML = `<strong>내 순위 ${rank}위 / ${total}명</strong> · ${escapeHtml(entry.nickname)} · 레이팅 ${entry.rating}점 · ${wins}승 ${losses}패 (승률 ${winRate}%) · 최고 ${entry.bestStreak}연승`;
  }

  _renderPodium(list) {
    if (!this.podiumEl) return;
    this.podiumEl.innerHTML = '';
    const medals = ['🥇 1위', '🥈 2위', '🥉 3위'];
    for (let i = 0; i < 3; i++) {
      const u = list[i];
      const card = el('div', { className: `podium-card rank-${i + 1}` });
      if (u) {
        const wins = u.filterWins ?? u.wins ?? 0;
        const games = u.filterGames ?? u.gamesPlayed ?? 0;
        const losses = Math.max(0, games - wins);
        card.appendChild(el('div', { className: 'hud-sub', textContent: medals[i] }));
        card.appendChild(el('strong', { textContent: u.nickname }));
        card.appendChild(el('div', { className: 'hud-sub', textContent: `레이팅 ${u.rating} · ${wins}승 ${losses}패` }));
      } else {
        card.appendChild(el('div', { className: 'hud-sub', textContent: medals[i] }));
        card.appendChild(el('div', { className: 'hud-sub', textContent: '도전자를 기다리는 중' }));
      }
      this.podiumEl.appendChild(card);
    }
  }

  _renderTable(list) {
    if (!this.tableBodyEl) return;
    this.tableBodyEl.innerHTML = '';
    if (list.length === 0) {
      this.tableBodyEl.innerHTML = '<tr><td colspan="6">아직 등록된 회원이 없습니다. 회원가입 후 경기를 플레이해 보세요!</td></tr>';
      return;
    }
    list.forEach((u) => {
      const wins = u.filterWins ?? u.wins ?? 0;
      const games = u.filterGames ?? u.gamesPlayed ?? 0;
      const losses = Math.max(0, games - wins);
      const rate = u.filterWinRate ?? (games > 0 ? Math.round((wins / games) * 100) : 0);
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${u.rank}</td>
        <td><strong>${escapeHtml(u.nickname)}</strong>${u.username ? ` <span class="hud-sub">@${escapeHtml(u.username)}</span>` : ''}</td>
        <td>${u.rating}</td>
        <td>${wins}승 ${losses}패</td>
        <td>${rate}%</td>
        <td>${u.bestStreak}연승</td>
      `;
      this.tableBodyEl.appendChild(tr);
    });
  }

  _renderMatches(matches) {
    if (!this.matchesBodyEl) return;
    this.matchesBodyEl.innerHTML = '';
    if (matches.length === 0) {
      this.matchesBodyEl.innerHTML = '<tr><td colspan="4">해당 조건의 최근 경기 기록이 없습니다.</td></tr>';
      return;
    }
    matches.forEach((m) => {
      const gName = GAME_BY_ID.get(m.gameId)?.name || m.gameId;
      const date = new Date(m.ts).toLocaleString('ko-KR', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
      const tag = m.code === 'AI-MODE' ? ' · AI학습' : '';
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${escapeHtml(date)}</td>
        <td>${m.maxPlayers}인${tag} · ${escapeHtml(gName)}</td>
        <td><strong>${escapeHtml(m.winnerName || '무승부')}</strong></td>
        <td>${escapeHtml(m.reason || '-')}</td>
      `;
      this.matchesBodyEl.appendChild(tr);
    });
  }
}
