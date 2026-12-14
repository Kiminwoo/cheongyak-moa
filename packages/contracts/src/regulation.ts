/**
 * 투기과열지구·조정대상지역 지정 현황(국토교통부 고시)입니다. 공공 API가 없어 고시가 바뀌면 직접 갱신합니다.
 * - 2025-10-16: 서울 25개 구 전체, 경기 과천·광명·성남(분당·수정·중원)·수원(영통·장안·팔달)·안양 동안·용인 수지·의왕·하남
 * - 2026-07-01: 경기 화성 동탄구·용인 기흥구·구리시
 * 두 지정의 대상 지역이 같아 하나의 목록으로 둡니다.
 */
export const REGULATION_CHECKED = '2026-12-14';

export interface RegulatedArea {
  /** 표시 이름(예: 서울 강남구, 용인시 기흥구). */
  name: string;
  since: string;
}

type Rule = { city: string; districts?: string[]; since: string };

const GYEONGGI: Rule[] = [
  { city: '과천시', since: '2025-10-16' },
  { city: '광명시', since: '2025-10-16' },
  { city: '성남시', since: '2025-10-16' },
  { city: '수원시', districts: ['영통구', '장안구', '팔달구'], since: '2025-10-16' },
  { city: '안양시', districts: ['동안구'], since: '2025-10-16' },
  { city: '용인시', districts: ['수지구'], since: '2025-10-16' },
  { city: '용인시', districts: ['기흥구'], since: '2026-07-01' },
  { city: '의왕시', since: '2025-10-16' },
  { city: '하남시', since: '2025-10-16' },
  { city: '구리시', since: '2026-07-01' },
  // 구 신설 전 주소(동탄면·동 이름만 적힌 주소)는 경계를 확신할 수 없어 표시하지 않습니다.
  { city: '화성시', districts: ['동탄구'], since: '2026-07-01' },
];

/**
 * 공고 주소가 현재 투기과열지구·조정대상지역에 속하면 지역 정보를 돌려줍니다.
 * 주소로 판단할 수 없으면 null이며, null이 비규제지역이라는 뜻은 아닙니다.
 */
export function regulatedArea(region: string, address: string): RegulatedArea | null {
  const text = address.replace(/\s+/g, ' ');
  if (region === '서울') {
    const district = /([가-힣]+구)(?:\s|$)/.exec(text.replace(/^서울(?:특별시)?\s?/, ''));
    return { name: district ? `서울 ${district[1]}` : '서울 전역', since: '2025-10-16' };
  }
  if (region !== '경기') return null;
  for (const rule of GYEONGGI) {
    if (!text.includes(rule.city)) continue;
    if (!rule.districts) return { name: rule.city, since: rule.since };
    const district = rule.districts.find((name) => text.includes(name));
    if (district) return { name: `${rule.city} ${district}`, since: rule.since };
  }
  return null;
}
