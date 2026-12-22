'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Save, Sparkles, X } from 'lucide-react';
import { api, errorMessage } from '@/services/api';
import { Badge, Button, Card, ErrorBanner, Field, Input, LoadingBlock, PageHeader, Select, Toggle } from '@/components/ui';
import { useToast } from '@/components/Toast';

interface ChatReward {
  enabled: boolean;
  rewardAmount: number;
  cooldownSeconds: number;
  bonusChance: number;
  bonusMin: number;
  bonusMax: number;
  minMessageLength: number;
  excludedChannelIds: string[];
  excludedRoleIds: string[];
}

interface GuildInfo {
  connected: boolean;
  guildName: string | null;
  channels: Array<{ id: string; name: string }>;
  roles: Array<{ id: string; name: string; color: string }>;
}

interface FormState {
  enabled: boolean;
  rewardAmount: string;
  cooldownSeconds: string;
  bonusChance: string;
  bonusMin: string;
  bonusMax: string;
  minMessageLength: string;
  excludedChannelIds: string[];
  excludedRoleIds: string[];
}

export default function ChatRewardPage() {
  const toast = useToast();
  const [form, setForm] = useState<FormState | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [guild, setGuild] = useState<GuildInfo | null>(null);
  const [channelPick, setChannelPick] = useState('');
  const [rolePick, setRolePick] = useState('');
  const [manualChannel, setManualChannel] = useState('');
  const [manualRole, setManualRole] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api<ChatReward>('/api/chat-reward');
      setForm({
        enabled: res.enabled,
        rewardAmount: String(res.rewardAmount),
        cooldownSeconds: String(res.cooldownSeconds),
        bonusChance: String(res.bonusChance),
        bonusMin: String(res.bonusMin),
        bonusMax: String(res.bonusMax),
        minMessageLength: String(res.minMessageLength),
        excludedChannelIds: res.excludedChannelIds,
        excludedRoleIds: res.excludedRoleIds,
      });
      try {
        const g = await api<GuildInfo>('/api/discord/guild');
        setGuild(g);
      } catch {
        setGuild(null);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const channelNames = useMemo(() => new Map((guild?.channels ?? []).map((c) => [c.id, c.name])), [guild]);
  const roleNames = useMemo(() => new Map((guild?.roles ?? []).map((r) => [r.id, r.name])), [guild]);

  const update = (patch: Partial<FormState>) => setForm((prev) => (prev ? { ...prev, ...patch } : prev));

  const addChannel = (id: string) => {
    const value = id.trim();
    if (!value || !form) return;
    if (form.excludedChannelIds.includes(value)) return;
    update({ excludedChannelIds: [...form.excludedChannelIds, value] });
  };
  const addRole = (id: string) => {
    const value = id.trim();
    if (!value || !form) return;
    if (form.excludedRoleIds.includes(value)) return;
    update({ excludedRoleIds: [...form.excludedRoleIds, value] });
  };

  const save = async () => {
    if (!form) return;
    const numberFields: Array<[keyof FormState, string]> = [
      ['rewardAmount', '채팅 1회당 지급 Poke'],
      ['cooldownSeconds', '보상 지급 쿨다운'],
      ['bonusChance', '추가 보상 확률'],
      ['bonusMin', '추가 보상 최소 금액'],
      ['bonusMax', '추가 보상 최대 금액'],
      ['minMessageLength', '최소 메시지 길이'],
    ];
    const payload: Record<string, unknown> = {
      enabled: form.enabled,
      excludedChannelIds: form.excludedChannelIds,
      excludedRoleIds: form.excludedRoleIds,
    };
    for (const [key, label] of numberFields) {
      const raw = String(form[key]).trim();
      const num = Number(raw);
      if (raw === '' || !Number.isFinite(num)) {
        toast.error(`${label} 값을 숫자로 입력하세요.`);
        return;
      }
      payload[key] = num;
    }
    setSaving(true);
    try {
      const res = await api<ChatReward>('/api/chat-reward', { method: 'PUT', body: payload });
      setForm({
        enabled: res.enabled,
        rewardAmount: String(res.rewardAmount),
        cooldownSeconds: String(res.cooldownSeconds),
        bonusChance: String(res.bonusChance),
        bonusMin: String(res.bonusMin),
        bonusMax: String(res.bonusMax),
        minMessageLength: String(res.minMessageLength),
        excludedChannelIds: res.excludedChannelIds,
        excludedRoleIds: res.excludedRoleIds,
      });
      toast.success('채팅 보상 설정이 저장되었습니다. 봇에 즉시 반영됩니다.');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="채팅 보상 관리"
        description="Discord 채팅 보상 지급 규칙을 설정합니다. 변경 사항은 봇에 즉시 반영됩니다."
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
            <Card title="보상 기본 설정">
              <div className="mb-5 rounded-lg border border-slate-200 bg-slate-50 p-4">
                <Toggle
                  checked={form.enabled}
                  onChange={(v) => update({ enabled: v })}
                  label="채팅 보상 기능 활성화"
                  description="비활성화하면 채팅으로 Poke가 지급되지 않습니다."
                />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="채팅 1회당 지급 Poke" hint="메시지 조건을 만족할 때마다 지급되는 기본 금액">
                  <Input type="number" min={0} step={1} value={form.rewardAmount} onChange={(e) => update({ rewardAmount: e.target.value })} />
                </Field>
                <Field label="보상 지급 쿨다운 (초)" hint="한 이용자에게 보상을 다시 지급하기까지의 최소 간격">
                  <Input type="number" min={0} step={1} value={form.cooldownSeconds} onChange={(e) => update({ cooldownSeconds: e.target.value })} />
                </Field>
                <Field label="최소 메시지 길이 (글자)" hint="이보다 짧은 메시지는 보상하지 않습니다.">
                  <Input type="number" min={0} step={1} value={form.minMessageLength} onChange={(e) => update({ minMessageLength: e.target.value })} />
                </Field>
              </div>
            </Card>

            <Card title="추가 보상 설정" description="확률에 따라 기본 보상에 추가 Poke를 더 지급합니다.">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <Field label="추가 보상 확률 (%)" hint="0 ~ 100">
                  <Input type="number" min={0} max={100} step="0.1" value={form.bonusChance} onChange={(e) => update({ bonusChance: e.target.value })} />
                </Field>
                <Field label="추가 보상 최소 금액 (Poke)">
                  <Input type="number" min={0} step={1} value={form.bonusMin} onChange={(e) => update({ bonusMin: e.target.value })} />
                </Field>
                <Field label="추가 보상 최대 금액 (Poke)">
                  <Input type="number" min={0} step={1} value={form.bonusMax} onChange={(e) => update({ bonusMax: e.target.value })} />
                </Field>
              </div>
              <div className="mt-4 rounded-lg bg-brand-50 px-4 py-3 text-xs leading-relaxed text-brand-800">
                기본 보상 <b>{form.rewardAmount || '0'} Poke</b> 지급 시 <b>{form.bonusChance || '0'}%</b> 확률로{' '}
                <b>{form.bonusMin || '0'} ~ {form.bonusMax || '0'} Poke</b>가 추가로 지급됩니다. 봇·웹훅 메시지, 짧은 메시지, 반복 도배 메시지는
                보상에서 제외됩니다.
              </div>
            </Card>

            <Card title="보상 제외 채널" description="선택한 채널에서는 채팅 보상이 지급되지 않습니다.">
              <div className="flex flex-wrap gap-2">
                {form.excludedChannelIds.length === 0 ? <p className="text-sm text-slate-500">제외된 채널이 없습니다.</p> : null}
                {form.excludedChannelIds.map((id) => (
                  <span key={id} className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
                    # {channelNames.get(id) ?? id}
                    <button
                      onClick={() => update({ excludedChannelIds: form.excludedChannelIds.filter((c) => c !== id) })}
                      className="text-slate-400 hover:text-red-600"
                      aria-label="제거"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </span>
                ))}
              </div>
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="label-base">Discord 채널에서 선택</label>
                  <div className="flex gap-2">
                    <Select value={channelPick} onChange={(e) => setChannelPick(e.target.value)}>
                      <option value="">{guild?.connected ? '채널 선택' : '봇 연결 시 채널 목록 표시'}</option>
                      {(guild?.channels ?? [])
                        .filter((c) => !form.excludedChannelIds.includes(c.id))
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            #{c.name}
                          </option>
                        ))}
                    </Select>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        if (!channelPick) return;
                        addChannel(channelPick);
                        setChannelPick('');
                      }}
                      disabled={!channelPick}
                    >
                      추가
                    </Button>
                  </div>
                </div>
                <div>
                  <label className="label-base">채널 ID 직접 입력</label>
                  <div className="flex gap-2">
                    <Input value={manualChannel} onChange={(e) => setManualChannel(e.target.value)} placeholder="예: 123456789012345678" />
                    <Button
                      variant="secondary"
                      onClick={() => {
                        addChannel(manualChannel);
                        setManualChannel('');
                      }}
                      disabled={!manualChannel.trim()}
                    >
                      <Plus className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </div>
            </Card>

            <Card title="보상 제외 역할" description="선택한 역할을 가진 이용자는 채팅 보상을 받지 않습니다.">
              <div className="flex flex-wrap gap-2">
                {form.excludedRoleIds.length === 0 ? <p className="text-sm text-slate-500">제외된 역할이 없습니다.</p> : null}
                {form.excludedRoleIds.map((id) => (
                  <span key={id} className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
                    @ {roleNames.get(id) ?? id}
                    <button
                      onClick={() => update({ excludedRoleIds: form.excludedRoleIds.filter((r) => r !== id) })}
                      className="text-slate-400 hover:text-red-600"
                      aria-label="제거"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </span>
                ))}
              </div>
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="label-base">Discord 역할에서 선택</label>
                  <div className="flex gap-2">
                    <Select value={rolePick} onChange={(e) => setRolePick(e.target.value)}>
                      <option value="">{guild?.connected ? '역할 선택' : '봇 연결 시 역할 목록 표시'}</option>
                      {(guild?.roles ?? [])
                        .filter((r) => !form.excludedRoleIds.includes(r.id))
                        .map((r) => (
                          <option key={r.id} value={r.id}>
                            @{r.name}
                          </option>
                        ))}
                    </Select>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        if (!rolePick) return;
                        addRole(rolePick);
                        setRolePick('');
                      }}
                      disabled={!rolePick}
                    >
                      추가
                    </Button>
                  </div>
                </div>
                <div>
                  <label className="label-base">역할 ID 직접 입력</label>
                  <div className="flex gap-2">
                    <Input value={manualRole} onChange={(e) => setManualRole(e.target.value)} placeholder="예: 123456789012345678" />
                    <Button
                      variant="secondary"
                      onClick={() => {
                        addRole(manualRole);
                        setManualRole('');
                      }}
                      disabled={!manualRole.trim()}
                    >
                      <Plus className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </div>
            </Card>
          </div>

          <div className="space-y-5">
            <Card title="적용 규칙 요약">
              <ul className="space-y-3 text-sm text-slate-600">
                <li className="flex items-start gap-2">
                  <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" />
                  <span>메시지 길이 {form.minMessageLength || '0'}자 이상, 쿨다운 {form.cooldownSeconds || '0'}초.</span>
                </li>
                <li className="flex items-start gap-2">
                  <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" />
                  <span>봇 메시지, 웹훅 메시지, 시스템 메시지는 지급 대상에서 제외됩니다.</span>
                </li>
                <li className="flex items-start gap-2">
                  <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" />
                  <span>같은 내용을 반복해서 보내는 도배 메시지는 10분간 보상하지 않습니다.</span>
                </li>
                <li className="flex items-start gap-2">
                  <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" />
                  <span>동시에 여러 메시지가 도착해도 데이터베이스 원자적 처리로 중복 지급되지 않습니다.</span>
                </li>
              </ul>
            </Card>
            <Card title="Discord 서버 연결 상태">
              {guild?.connected ? (
                <div className="space-y-2 text-sm text-slate-600">
                  <div className="flex items-center gap-2">
                    <Badge tone="green">봇 연결됨</Badge>
                    <span className="font-medium text-slate-800">{guild.guildName ?? '서버 정보 없음'}</span>
                  </div>
                  <p className="text-xs text-slate-500">
                    채널 {guild.channels.length}개, 역할 {guild.roles.length}개를 불러왔습니다. 목록에 없으면 ID를 직접 입력할 수 있습니다.
                  </p>
                </div>
              ) : (
                <div className="space-y-2 text-sm text-slate-600">
                  <Badge tone="amber">봇 미연결</Badge>
                  <p className="text-xs leading-relaxed text-slate-500">
                    봇이 아직 Discord에 연결되지 않았거나 Render 유휴 상태입니다. 채널·역할 ID를 직접 입력해 설정할 수 있습니다.
                  </p>
                </div>
              )}
            </Card>
          </div>
        </div>
      ) : null}
    </div>
  );
}
