/** 화면이 그려지기 전에 저장된 테마·글자 크기를 적용 (깜빡임 방지) */
(function () {
  try {
    var doc = document.documentElement;
    var t = localStorage.getItem('duel_arena_theme');
    doc.dataset.theme = (t === 'rezero') ? 'rezero' : 'apple';
    var m = localStorage.getItem('duel_arena_motion');
    if (m === 'reduced') doc.dataset.motion = 'reduced';
    var g = localStorage.getItem('duel_arena_grid_cols');
    if (g === '2' || g === '3' || g === '4') doc.dataset.gridCols = g;
    var sp = localStorage.getItem('duel_arena_show_ping');
    if (sp === '0') doc.dataset.showPing = '0';
    var sg = localStorage.getItem('duel_arena_show_guide');
    if (sg === '0') doc.dataset.showGuide = '0';
    var fs = localStorage.getItem('duel_arena_font_size');
    if (fs === 'sm') doc.style.fontSize = '14px';
    else if (fs === 'lg') doc.style.fontSize = '18px';
    var acc = localStorage.getItem('duel_arena_accent');
    var presets = {
      blue: ['#0071E3', '#0077ED', 'rgba(0, 113, 227, 0.12)'],
      purple: ['#A855F7', '#B975F9', 'rgba(168, 85, 247, 0.18)'],
      emerald: ['#10B981', '#059669', 'rgba(16, 185, 129, 0.16)'],
      coral: ['#F43F5E', '#E11D48', 'rgba(244, 63, 94, 0.16)'],
      gold: ['#D97706', '#B45309', 'rgba(217, 119, 6, 0.16)']
    };
    if (acc && presets[acc]) {
      doc.style.setProperty('--accent', presets[acc][0]);
      doc.style.setProperty('--accent-hover', presets[acc][1]);
      doc.style.setProperty('--accent-soft', presets[acc][2]);
    }
  } catch (e) {
    document.documentElement.dataset.theme = 'apple';
  }
})();
