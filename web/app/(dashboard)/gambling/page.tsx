'use client';

import { useCallback, useEffect, useState } from 'react';
import { Dices, Save, ShieldAlert, Ticket } from 'lucide-react';
import { api, errorMessage } from '@/services/api';
import { Button, Card, ErrorBanner, Field, Input, LoadingBlock, PageHeader, Toggle } from '@/components/ui';
import { useToast } from '@/components/Toast';
import { formatNumber } from '@/lib/format';

interface ModeData {
  key: string;
  name: string;
  enabled: boolean;
  winProbability: number | null;
  winMultiplier: number | null;
  lossRatio: number | null;
}

interface GamblingData {
  enabled: boolean;
  winProbability: number;
  minBet: number;
  maxBet: number;
  winMultiplier: number;
  lossRatio: number;
  modes: ModeData[];
  boost: {
    enabled: boolean;
    probabilityBonus: number;
    maxWinProbability: number;
    pricingType: 'fixed' | 'percentage';
    fixedPrice: number;
    feePercent: number;
    allowedModes: string[];
  };
}

interface ModeForm {
  key: string;
  name: string;
  enabled: boolean;
  winProbability: string;
  winMultiplier: string;
  lossRatio: string;
}

interface FormState {
  enabled: boolean;
  winProbability: string;
  minBet: string;
  maxBet: string;
  winMultiplier: string;
  lossRatio: string;
  modes: ModeForm[];
  boostEnabled: boolean;
  probabilityBonus: string;
  maxWinProbability: string;
  pricingType: 'fixed' | 'percentage';
  fixedPrice: string;
  feePercent: string;
  allowedModes: string[];
}

export default function GamblingPage() {
  const toast = useToast();
  const [form, setForm] = useState<FormState | null>(null);
  const [exampleBet, setExampleBet] = useState('10000');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const applyData = (data: GamblingData) => {
    setForm({
      enabled: data.enabled,
      winProbability: String(data.winProbability),
      minBet: String(data.minBet),
      maxBet: String(data.maxBet),
      winMultiplier: String(data.winMultiplier),
      lossRatio: String(data.lossRatio),
      modes: data.modes.map((m) => ({
        key: m.key,
        name: m.name,
        enabled: m.enabled,
        winProbability: m.winProbability === null ? '' : String(m.winProbability),
        winMultiplier: m.winMultiplier === null ? '' : String(m.winMultiplier),
        lossRatio: m.lossRatio === null ? '' : String(m.lossRatio),
      })),
      boostEnabled: data.boost.enabled,
      probabilityBonus: String(data.boost.probabilityBonus),
      maxWinProbability: String(data.boost.maxWinProbability),
      pricingType: data.boost.pricingType,
      fixedPrice: String(data.boost.fixedPrice),
      feePercent: String(data.boost.feePercent),
      allowedModes: data.boost.allowedModes,
    });
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api<GamblingData>('/api/gambling');
      applyData(res);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const update = (patch: Partial<FormState>) => setForm((prev) => (prev ? { ...prev, ...patch } : prev));

  const updateMode = (key: string, patch: Partial<ModeForm>) => {
    if (!form) return;
    update({ modes: form.modes.map((m) => (m.key === key ? { ...m, ...patch } : m)) });
  };

  const num = (value: string, label: string): number | null => {
    const trimmed = value.trim();
    if (trimmed === '') {
      toast.error(`${label} 값을 입력하세요.`);
      return null;
    }
    const n = Number(trimmed);
    if (!Number.isFinite(n)) {
      toast.error(`${label} 값을 숫자로 입력하세요.`);
      return null;
    }
    return n;
  };

  const override = (value: string, label: string): number | null | undefined => {
    const trimmed = value.trim();
    if (trimmed === '') return null;
    const n = Number(trimmed);
    if (!Number.isFinite(n)) {
      toast.error(`${label} 값을 숫자로 입력하세요.`);
      return undefined;
    }
    return n;
  };

  const save = async () => {
    if (!form) return;
    const winProbability = num(form.winProbability, '기본 승리 확률');
    const minBet = num(form.minBet, '최소 베팅 금액');
    const maxBet = num(form.maxBet, '최대 베팅 금액');
    const winMultiplier = num(form.winMultiplier, '승리 시 배당 배율');
    const lossRatio = num(form.lossRatio, '패배 시 손실 비율');
    const probabilityBonus = num(form.probabilityBonus, '강화권 승리 확률 보정값');
    const maxWinProbability = num(form.maxWinProbability, '최대 적용 승리 확률');
    const fixedPrice = num(form.fixedPrice, '강화권 고정 가격');
    const feePercent = num(form.feePercent, '강화권 수수료 비율');
    if (
      winProbability === null ||
      minBet === null ||
      maxBet === null ||
      winMultiplier === null ||
      lossRatio === null ||
      probabilityBonus === null ||
      maxWinProbability === null ||
      fixedPrice === null ||
      feePercent === null
    ) {
      return;
    }

    const modesPayload: Array<Record<string, unknown>> = [];
    for (const m of form.modes) {
      if (!m.name.trim()) {
        toast.error('도박 방식 이름을 입력하세요.');
        return;
      }
      const wp = override(m.winProbability, `${m.name} 승리 확률 오버라이드`);
      const wm = override(m.winMultiplier, `${m.name} 배당 배율 오버라이드`);
      const lr = override(m.lossRatio, `${m.name} 손실 비율 오버라이드`);
      if (wp === undefined || wm === undefined || lr === undefined) return;
      modesPayload.push({
        key: m.key,
        name: m.name.trim(),
        enabled: m.enabled,
        winProbability: wp,
        winMultiplier: wm,
        lossRatio: lr,
      });
    }

    const payload = {
      enabled: form.enabled,
      winProbability,
      minBet,
      maxBet,
      winMultiplier,
      lossRatio,
      modes: modesPayload,
      boost: {
        enabled: form.boostEnabled,
        probabilityBonus,
        maxWinProbability,
        pricingType: form.pricingType,
        fixedPrice,
        feePercent,
        allowedModes: form.allowedModes,
      },
    };

    setSaving(true);
    try {
      const res = await api<GamblingData>('/api/gambling', { method: 'PUT', body: payload });
      applyData(res);
      toast.success('도박 설정이 저장되었습니다.');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const example = (() => {
    if (!form) return null;
    const bet = Number(exampleBet);
    if (!Number.isFinite(bet) || bet <= 0) return null;
    const fee = form.pricingType === 'fixed' ? Number(form.fixedPrice || 0) : Math.round((bet * Number(form.feePercent || 0)) / 100);
    const base = Number(form.winProbability || 0);
    const boosted = Math.min(base + Number(form.probabilityBonus || 0), Number(form.maxWinProbability || 100));
    return { bet, fee, total: bet + fee, base, boosted };
  })();

  const enabledModeName = (key: string) => form?.modes.find((m) => m.key === key)?.name ?? key;

  return (
    <div>
      <PageHeader
        title="도박 관리"
        description="도박 시스템과 강화권의 확률·가격 정책을 설정합니다. 모든 결과는 서버에서 안전한 난수로 결정됩니다."
        actions={
          <Button onClick={save} loading={saving} disabled={!form}>
            <Save className="h-4 w-4" /> 설정 저장
          </Button>
        }
      />

      {error ? <ErrorBanner message={error} onRetry={load} /> : null}
      {loading || !form ? <LoadingBlock /> : null}

      {form ? (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
          <div className="space-y-5 xl:col-span-2">
            <Card title="기본 도박 설정" description="도박 방식에 별도 오버라이드가 없으면 아래 공통 값을 사용합니다.">
              <div className="mb-5 rounded-lg border border-slate-200 bg-slate-50 p-4">
                <Toggle
                  checked={form.enabled}
                  onChange={(v) => update({ enabled: v })}
                  label="도박 시스템 활성화"
                  description="비활성화하면 Discord /도박 명령어가 거부됩니다."
                />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <Field label="기본 승리 확률 (%)" hint="0 ~ 100">
                  <Input type="number" min={0} max={100} step="0.1" value={form.winProbability} onChange={(e) => update({ winProbability: e.target.value })} />
                </Field>
                <Field label="최소 베팅 금액 (Poke)">
                  <Input type="number" min={1} step={1} value={form.minBet} onChange={(e) => update({ minBet: e.target.value })} />
                </Field>
                <Field label="최대 베팅 금액 (Poke)">
                  <Input type="number" min={1} step={1} value={form.maxBet} onChange={(e) => update({ maxBet: e.target.value })} />
                </Field>
                <Field label="승리 시 배당 배율" hint="예: 2 → 베팅 1,000 Poke 승리 시 2,000 Poke 지급">
                  <Input type="number" min={0.01} max={100} step="0.01" value={form.winMultiplier} onChange={(e) => update({ winMultiplier: e.target.value })} />
                </Field>
                <Field label="패배 시 손실 비율 (%)" hint="100이면 베팅 전액 손실, 50이면 절반만 손실">
                  <Input type="number" min={0} max={100} step="0.1" value={form.lossRatio} onChange={(e) => update({ lossRatio: e.target.value })} />
                </Field>
                <div className="rounded-lg border border-brand-100 bg-brand-50 p-4 text-xs leading-relaxed text-brand-800">
                  승리 확률 <b>{form.winProbability}%</b>, 배당 <b>×{form.winMultiplier}</b>, 패배 시 베팅 금액의{' '}
                  <b>{form.lossRatio}%</b>를 잃습니다. 강화권 비용은 별도로 차감됩니다.
                </div>
              </div>
            </Card>

            <Card
              title="도박 방식별 개별 설정"
              description="방식별 이름, 활성화 여부와 승리 확률 / 배당 배율 / 손실 비율 오버라이드를 설정합니다. 비워두면 공통 설정을 사용합니다."
            >
              <div className="space-y-3">
                {form.modes.map((m) => (
                  <div key={m.key} className="rounded-xl border border-slate-200 p-4">
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
                      <div className="lg:w-52">
                        <Field label={`방식 이름 (${m.key})`}>
                          <Input value={m.name} onChange={(e) => updateMode(m.key, { name: e.target.value })} maxLength={30} />
                        </Field>
                      </div>
                      <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-3">
                        <Field label="승리 확률 (%)">
                          <Input
                            type="number"
                            min={0}
                            max={100}
                            step="0.1"
                            placeholder={`공통 ${form.winProbability}`}
                            value={m.winProbability}
                            onChange={(e) => updateMode(m.key, { winProbability: e.target.value })}
                          />
                        </Field>
                        <Field label="배당 배율">
                          <Input
                            type="number"
                            min={0.01}
                            max={100}
                            step="0.01"
                            placeholder={`공통 ${form.winMultiplier}`}
                            value={m.winMultiplier}
                            onChange={(e) => updateMode(m.key, { winMultiplier: e.target.value })}
                          />
                        </Field>
                        <Field label="손실 비율 (%)">
                          <Input
                            type="number"
                            min={0}
                            max={100}
                            step="0.1"
                            placeholder={`공통 ${form.lossRatio}`}
                            value={m.lossRatio}
                            onChange={(e) => updateMode(m.key, { lossRatio: e.target.value })}
                          />
                        </Field>
                      </div>
                      <div className="flex items-center gap-2 pb-2 lg:w-28">
                        <Toggle checked={m.enabled} onChange={(v) => updateMode(m.key, { enabled: v })} />
                        <span className="text-xs text-slate-500">{m.enabled ? '활성' : '비활성'}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </Card>

            <Card
              title="도박 강화권 설정"
              description="강화권은 도박 진행 시점에 구매해 즉시 사용합니다. 인벤토리에 저장되지 않습니다."
            >
              <div className="mb-5 rounded-lg border border-slate-200 bg-slate-50 p-4">
                <Toggle
                  checked={form.boostEnabled}
                  onChange={(v) => update({ boostEnabled: v })}
                  label="강화권 기능 활성화"
                  description="끄면 /도박에서 강화권 선택 버튼이 표시되지 않습니다."
                />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="승리 확률 보정값 (%p)" hint="기본 승리 확률에 더합니다. 예: 40% + 10%p = 50%">
                  <Input
                    type="number"
                    min={0}
                    max={100}
                    step="0.1"
                    value={form.probabilityBonus}
                    onChange={(e) => update({ probabilityBonus: e.target.value })}
                  />
                </Field>
                <Field label="최대 적용 승리 확률 (%)" hint="보정 후 이 값을 넘지 않습니다.">
                  <Input
                    type="number"
                    min={1}
                    max={100}
                    step="0.1"
                    value={form.maxWinProbability}
                    onChange={(e) => update({ maxWinProbability: e.target.value })}
                  />
                </Field>
              </div>

              <div className="mt-5">
                <p className="label-base">강화권 가격 계산 방식</p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => update({ pricingType: 'fixed' })}
                    className={`rounded-xl border p-4 text-left transition ${
                      form.pricingType === 'fixed' ? 'border-brand-500 bg-brand-50 ring-2 ring-brand-100' : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <p className="text-sm font-semibold text-slate-900">A. 고정 가격제</p>
                    <p className="mt-1 text-xs text-slate-500">도박 금액과 관계없이 정해진 가격을 부과합니다.</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => update({ pricingType: 'percentage' })}
                    className={`rounded-xl border p-4 text-left transition ${
                      form.pricingType === 'percentage' ? 'border-brand-500 bg-brand-50 ring-2 ring-brand-100' : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <p className="text-sm font-semibold text-slate-900">B. 수수료 비율제</p>
                    <p className="mt-1 text-xs text-slate-500">도박 금액에 설정된 비율을 곱해 추가 비용을 계산합니다.</p>
                  </button>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                {form.pricingType === 'fixed' ? (
                  <Field label="강화권 고정 가격 (Poke)" hint="예: 1,000 → 도박 금액과 무관하게 1,000 Poke">
                    <Input type="number" min={0} step={1} value={form.fixedPrice} onChange={(e) => update({ fixedPrice: e.target.value })} />
                  </Field>
                ) : (
                  <Field label="강화권 수수료 비율 (%)" hint="예: 베팅 10,000 Poke, 수수료 10% → 추가 비용 1,000 Poke">
                    <Input type="number" min={0} max={100} step="0.1" value={form.feePercent} onChange={(e) => update({ feePercent: e.target.value })} />
                  </Field>
                )}
              </div>

              <div className="mt-5">
                <p className="label-base">강화권 사용 가능 도박 종류</p>
                <div className="flex flex-wrap gap-2">
                  {form.modes.map((m) => {
                    const checked = form.allowedModes.includes(m.key);
                    return (
                      <label
                        key={m.key}
                        className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm transition ${
                          checked ? 'border-brand-500 bg-brand-50 text-brand-800' : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const next = e.target.checked
                              ? [...form.allowedModes, m.key]
                              : form.allowedModes.filter((k) => k !== m.key);
                            update({ allowedModes: next });
                          }}
                          className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                        />
                        {m.name} ({m.key})
                      </label>
                    );
                  })}
                </div>
              </div>
            </Card>
          </div>

          <div className="space-y-5">
            <Card title="가격 예시 계산" description="현재 입력한 값으로 강화권 비용과 확률을 미리 계산합니다.">
              <Field label="예시 베팅 금액 (Poke)">
                <Input type="number" min={1} step={1} value={exampleBet} onChange={(e) => setExampleBet(e.target.value)} />
              </Field>
              {example ? (
                <div className="mt-4 space-y-2 rounded-lg bg-slate-50 p-4 text-sm text-slate-700">
                  <div className="flex justify-between">
                    <span>베팅 금액</span>
                    <b>{formatNumber(example.bet)} Poke</b>
                  </div>
                  <div className="flex justify-between">
                    <span>강화권 비용 ({form.pricingType === 'fixed' ? '고정 가격제' : `수수료 ${form.feePercent}%`})</span>
                    <b>{formatNumber(example.fee)} Poke</b>
                  </div>
                  <div className="flex justify-between border-t border-slate-200 pt-2">
                    <span>총 필요 금액</span>
                    <b className="text-brand-700">{formatNumber(example.total)} Poke</b>
                  </div>
                  <div className="flex justify-between">
                    <span>승리 확률</span>
                    <b>
                      {example.base}% → {example.boosted}%
                    </b>
                  </div>
                  <p className="pt-1 text-xs text-slate-500">
                    강화권을 사용하면 베팅 금액과 강화권 비용을 합산한 잔액이 필요합니다. 잔액이 부족하면 도박을 진행할 수 없습니다.
                  </p>
                </div>
              ) : null}
            </Card>

            <Card title="강화권 사용 가능 방식">
              {form.allowedModes.length === 0 ? (
                <p className="text-sm text-slate-500">사용 가능한 도박 방식이 없습니다.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {form.allowedModes.map((key) => (
                    <span key={key} className="rounded-full bg-brand-50 px-3 py-1 text-xs font-medium text-brand-700 ring-1 ring-inset ring-brand-200">
                      <Ticket className="mr-1 inline h-3 w-3" />
                      {enabledModeName(key)}
                    </span>
                  ))}
                </div>
              )}
              <div className="mt-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-800">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  도박 기록은 별도 영구 컬렉션에 저장하지 않습니다. 잔액 변동과 정산 요약만 거래 내역과 관리자 로그에 기록됩니다.
                </span>
              </div>
            </Card>

            <Card title="도박 처리 규칙">
              <ul className="space-y-2.5 text-sm text-slate-600">
                <li className="flex gap-2">
                  <Dices className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" />
                  결과는 서버의 암호학적 안전 난수로 결정되며, 확정된 결과는 변경할 수 없습니다.
                </li>
                <li className="flex gap-2">
                  <Dices className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" />
                  잔액 확인과 차감·정산은 하나의 데이터베이스 트랜잭션으로 처리합니다.
                </li>
                <li className="flex gap-2">
                  <Dices className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" />
                  강화권 선택을 취소하거나 60초 안에 선택하지 않으면 일반 도박을 자동 실행하지 않습니다.
                </li>
              </ul>
            </Card>
          </div>
        </div>
      ) : null}
    </div>
  );
}
