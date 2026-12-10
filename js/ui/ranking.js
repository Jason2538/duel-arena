/**
 * 전체 랭킹 & 최근 전적 컨트롤러
 */

import { GAME_BY_ID } from '../games/catalog.js';
import { qs, qsa, el, escapeHtml } from '../utils/dom.js';
import { sound } from '../utils/sound.js';

export class RankingController {
  constructor({ network }) {
    this.network = network;
    this.filter = 'all';
    this.sortBy = 'rating';

    this.podiumEl = qs('#ranking-podium');
    this.myRankEl = qs('#ranking-my-card');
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
    const res = await this.network.getRankings({
      filter: this.filter,
      sortBy: this.sortBy,
      limit: 50
    });
    if (!res.ok) return;
    this._renderMyRank(res.myRank, res.myEntry, res.totalRanked);
    this._renderPodium(res.rankings || []);
    this._renderTable(res.rankings || []);
    this._renderMatches(res.recentMatches || []);
  }

  _renderMyRank(rank, entry, total) {
    if (!this.myRankEl) return;
    if (!entry) {
      this.myRankEl.textContent = '로그인 후 경기를 완료하면 내 순위가 기록됩니다.';
      return;
    }
    const winRate = entry.gamesPlayed > 0 ? Math.round((entry.wins / entry.gamesPlayed) * 100) : 0;
    this.myRankEl.innerHTML = `<strong>내 순위 ${rank}위 / ${total}명</strong> · ${escapeHtml(entry.nickname)} · 레이팅 ${entry.rating}점 · ${entry.wins}승 ${entry.losses}패 (승률 ${winRate}%) · 최고 ${entry.bestStreak}연승`;
  }

  _renderPodium(list) {
    if (!this.podiumEl) return;
    this.podiumEl.innerHTML = '';
    const medals = ['🥇 1위', '🥈 2위', '🥉 3위'];
    for (let i = 0; i < 3; i++) {
      const u = list[i];
      const card = el('div', { className: `podium-card ${i === 0 ? 'rank-1' : ''}` });
      if (u) {
        card.appendChild(el('div', { className: 'hud-sub', textContent: medals[i] }));
        card.appendChild(el('strong', { textContent: u.nickname }));
        card.appendChild(el('div', { className: 'hud-sub', textContent: `레이팅 ${u.rating} · ${u.wins}승 ${u.losses}패` }));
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
      this.tableBodyEl.innerHTML = '<tr><td colspan="6">등록된 랭킹 데이터가 없습니다.</td></tr>';
      return;
    }
    list.forEach((u) => {
      const rate = u.gamesPlayed > 0 ? Math.round((u.wins / u.gamesPlayed) * 100) : 0;
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${u.rank}</td>
        <td><strong>${escapeHtml(u.nickname)}</strong> <span class="hud-sub">@${escapeHtml(u.username)}</span></td>
        <td>${u.rating}</td>
        <td>${u.wins}승 ${u.losses}패</td>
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
      this.matchesBodyEl.innerHTML = '<tr><td colspan="4">최근 기록된 경기가 없습니다.</td></tr>';
      return;
    }
    matches.forEach((m) => {
      const gName = GAME_BY_ID.get(m.gameId)?.name || m.gameId;
      const date = new Date(m.ts).toLocaleString('ko-KR', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${escapeHtml(date)}</td>
        <td>${m.maxPlayers}인 · ${escapeHtml(gName)}</td>
        <td><strong>${escapeHtml(m.winnerName || '무승부')}</strong></td>
        <td>${escapeHtml(m.reason || '-')}</td>
      `;
      this.matchesBodyEl.appendChild(tr);
    });
  }
}
