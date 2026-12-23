export const TX_LABELS: Record<string, string> = {
  chat_reward: '채팅 보상',
  chat_bonus: '채팅 추가 보상',
  admin_grant: '관리자 Poke 지급',
  admin_deduct: '관리자 Poke 차감',
  stock_buy: '주식 구매',
  stock_sell: '주식 판매',
  shop_purchase: '상점 구매',
  game_reward: '게임 보상',
  gamble: '도박 정산',
  transfer_out: '송금 보냄',
  transfer_in: '송금 받음',
};

export const ADMIN_ACTION_LABELS: Record<string, string> = {
  admin_grant: '관리자 Poke 지급',
  admin_deduct: '관리자 Poke 차감',
  inventory_add: '인벤토리 물품 추가',
  inventory_remove: '인벤토리 물품 제거',
  settings_update: '설정 변경',
  stock_create: '종목 추가',
  stock_update: '종목 수정',
  stock_delete: '종목 삭제',
  shop_create: '상품 추가',
  shop_update: '상품 수정',
  shop_delete: '상품 삭제',
  game_create: '게임 추가',
  game_update: '게임 수정',
  game_delete: '게임 삭제',
  game_play: '게임 참여',
  gamble: '도박 실행',
  admin_login: '관리자 로그인',
  admin_login_failed: '관리자 로그인 실패',
  admin_logout: '관리자 로그아웃',
  password_change: '비밀번호 변경',
  backup_create: '백업 생성',
  backup_delete: '백업 삭제',
  admin_account_created: '관리자 계정 생성',
};

export const CATEGORY_LABELS: Record<string, string> = {
  admin: '관리자 작업',
  economy: '경제 활동',
  system: '시스템',
  auth: '인증',
};

export function actionLabel(action: string): string {
  if (action.startsWith('tx:')) {
    const key = action.slice(3);
    return TX_LABELS[key] ?? key;
  }
  return ADMIN_ACTION_LABELS[action] ?? action;
}

export const STOCK_TYPE_LABELS: Record<string, string> = {
  up: '상승형',
  down: '하락형',
  normal: '일반형',
};

export const GAME_TYPE_LABELS: Record<string, string> = {
  number_guess: '숫자 맞히기',
  lucky_box: '랜덤 상자 열기',
  lucky_number: '행운의 번호',
  random_bonus: '랜덤 보너스',
};

export const GAME_CONDITION_LABELS: Record<string, string> = {
  exact_match: '정답 일치 시 지급',
  chance: '확률에 따라 지급',
  always: '항상 지급',
};

export const TRANSACTION_TYPE_OPTIONS = Object.keys(TX_LABELS).map((key) => ({
  value: `tx:${key}`,
  label: TX_LABELS[key],
}));

export const ADMIN_ACTION_OPTIONS = [
  'admin_grant',
  'admin_deduct',
  'inventory_add',
  'inventory_remove',
  'settings_update',
  'stock_create',
  'stock_update',
  'stock_delete',
  'shop_create',
  'shop_update',
  'shop_delete',
  'game_create',
  'game_update',
  'game_delete',
  'game_play',
  'gamble',
  'admin_login',
  'admin_login_failed',
  'admin_logout',
  'password_change',
  'backup_create',
  'backup_delete',
].map((key) => ({ value: key, label: ADMIN_ACTION_LABELS[key] ?? key }));

export const GAMBLING_MODE_DEFAULT_NAMES: Record<string, string> = {
  coin: '코인 플립',
  dice: '주사위 홀짝',
  roulette: '룰렛 색상',
};
