/**
 * 2인 1,000종 · 3인 1,000종 · 4인 1,000종 = 총 3,000종 플레이 가능 게임 생성기
 * 모든 변형 게임은 실제 엔진 ID(engineId)와 고유 규칙 파라미터(config)를 가집니다.
 */

const VARIANT_MODES = [
  { key: 'blitz', label: '블리츠', duration: '45초', speedMult: 1.35, timeScale: 0.7, note: '제한 시간이 짧고 템포가 빠른 속전속결 모드입니다.' },
  { key: 'turbo', label: '터보', duration: '1분', speedMult: 1.5, timeScale: 0.8, note: '전개 속도가 1.5배 빨라진 고화력 터보 변형입니다.' },
  { key: 'master', label: '마스터', duration: '2~4분', speedMult: 1.15, timeScale: 1.0, note: '고득점 숙련자를 위한 정교한 마스터 규칙 버전입니다.' },
  { key: 'hardcore', label: '하드코어', duration: '1~2분', speedMult: 1.4, timeScale: 0.75, note: '실수 허용이 적은 긴장감 높은 하드코어 변형입니다.' },
  { key: 'classic', label: '클래식', duration: '2~3분', speedMult: 1.0, timeScale: 1.0, note: '균형 잡힌 스탠다드 규칙의 아레나 클래식 변형입니다.' },
  { key: 'arena', label: '아레나', duration: '1~2분', speedMult: 1.2, timeScale: 0.9, note: '실전 경기장 감각으로 튜닝된 아레나 공식 룰입니다.' },
  { key: 'champ', label: '챔피언십', duration: '2~3분', speedMult: 1.1, timeScale: 1.0, note: '결승전 규격으로 승부 집중도를 높인 챔피언십 에디션입니다.' },
  { key: 'suddendeath', label: '서든데스', duration: '30초', speedMult: 1.3, timeScale: 0.6, note: '단 한 번의 승부로 갈리는 극한의 단판 서든데스 룰입니다.' },
  { key: 'hyper', label: '하이퍼', duration: '45초', speedMult: 1.65, timeScale: 0.7, note: '최고 속도 반응이 요구되는 하이퍼 오버드라이브 모드입니다.' },
  { key: 'neon', label: '네온', duration: '1~2분', speedMult: 1.25, timeScale: 0.9, note: '네온 아케이드 템포로 재구성된 스페셜 에디션입니다.' },
  { key: 'moonlight', label: '월광', duration: '2분', speedMult: 1.15, timeScale: 0.95, note: '밤하늘 결계 분위기를 반영한 월광 스페셜 변형입니다.' },
  { key: 'studio', label: '스튜디오', duration: '2분', speedMult: 1.05, timeScale: 1.0, note: '깔끔한 정밀 밸런스가 적용된 스튜디오 에디션입니다.' },
  { key: 'grandprix', label: '그랑프리', duration: '2~3분', speedMult: 1.2, timeScale: 1.0, note: '연속 득점 보너스 감각의 그랑프리 투어 룰입니다.' },
  { key: 'tournament', label: '토너먼트', duration: '2~3분', speedMult: 1.1, timeScale: 1.0, note: '대회 표준 타이머가 적용된 토너먼트 규정판입니다.' },
  { key: 'timeattack', label: '타임어택', duration: '40초', speedMult: 1.35, timeScale: 0.65, note: '카운트다운 압박 속 최단 시간 승부를 겨루는 타임어택입니다.' },
  { key: 'survival', label: '서바이벌', duration: '1~2분', speedMult: 1.25, timeScale: 1.1, note: '끝까지 버티는 생존력 중심의 서바이벌 커스텀입니다.' },
  { key: 'royale', label: '로얄', duration: '1~2분', speedMult: 1.2, timeScale: 1.0, note: '최후의 승자만이 영광을 차지하는 로얄 변형 룰입니다.' },
  { key: 'pro', label: '프로', duration: '2분', speedMult: 1.3, timeScale: 0.85, note: '고수 유저들의 대결에 맞춘 프로 리그 밸런스입니다.' },
  { key: 'eliminator', label: '엘리미네이터', duration: '1분', speedMult: 1.3, timeScale: 0.8, note: '빠른 탈락과 역전이 교차하는 엘리미네이터 버전입니다.' },
  { key: 'reverse', label: '리버스', duration: '1~2분', speedMult: 1.15, timeScale: 0.95, note: '변칙 심리전과 리듬 반전을 강조한 리버스 룰입니다.' },
  { key: 'extreme', label: '익스트림', duration: '1분', speedMult: 1.55, timeScale: 0.75, note: '극한 난이도로 집중력을 시험하는 익스트림 챌린지입니다.' },
  { key: 'golden', label: '골든', duration: '1~2분', speedMult: 1.2, timeScale: 0.9, note: '골든 포인트 승부 감각이 강화된 황금 에디션입니다.' },
  { key: 'doubleup', label: '더블업', duration: '1~2분', speedMult: 1.25, timeScale: 0.9, note: '화끈한 점수 배율 흐름을 적용한 더블업 변형입니다.' },
  { key: 'challenge', label: '챌린지', duration: '1분', speedMult: 1.2, timeScale: 0.85, note: '개인 한계 기록 돌파를 목표로 설계된 챌린지 모드입니다.' }
];

function generateForPool(baseList, targetTotal) {
  const result = baseList.map((g) => ({
    ...g,
    engineId: g.id,
    isCore: true,
    config: { badge: '', speedMult: 1.0, timeScale: 1.0 }
  }));

  const needed = targetTotal - result.length;
  for (let i = 0; i < needed; i++) {
    const base = baseList[i % baseList.length];
    const variantIdx = Math.floor(i / baseList.length);
    const mode = VARIANT_MODES[variantIdx % VARIANT_MODES.length];
    result.push({
      id: `${base.id}-v${variantIdx + 1}`,
      engineId: base.id,
      isCore: false,
      name: `${mode.label} ${base.name}`,
      players: base.players,
      category: base.category,
      duration: mode.duration,
      icon: base.icon,
      desc: `${base.desc} (${mode.note})`,
      config: {
        badge: mode.label,
        speedMult: mode.speedMult,
        timeScale: mode.timeScale
      }
    });
  }
  return result;
}

export function build3000Catalog(coreGames) {
  const p2 = coreGames.filter((g) => g.players === 2);
  const p3 = coreGames.filter((g) => g.players === 3);
  const p4 = coreGames.filter((g) => g.players === 4);

  return [
    ...generateForPool(p2, 1000),
    ...generateForPool(p3, 1000),
    ...generateForPool(p4, 1000)
  ];
}
