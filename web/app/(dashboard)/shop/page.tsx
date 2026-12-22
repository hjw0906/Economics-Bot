'use client';

import { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { api, errorMessage } from '@/services/api';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  Field,
  Input,
  LoadingBlock,
  Modal,
  PageHeader,
  TextArea,
  Toggle,
} from '@/components/ui';
import ConfirmDialog from '@/components/ConfirmDialog';
import { useToast } from '@/components/Toast';
import { formatDate, formatNumber } from '@/lib/format';

interface ShopItem {
  id: string;
  name: string;
  description: string;
  price: number;
  imageUrl: string | null;
  stock: number;
  unlimited: boolean;
  enabled: boolean;
  soldCount: number;
  createdAt: string;
}

interface ShopForm {
  id?: string;
  name: string;
  description: string;
  price: string;
  imageUrl: string;
  stock: string;
  unlimited: boolean;
  enabled: boolean;
}

const EMPTY_FORM: ShopForm = {
  name: '',
  description: '',
  price: '100',
  imageUrl: '',
  stock: '10',
  unlimited: false,
  enabled: true,
};

export default function ShopPage() {
  const toast = useToast();
  const [items, setItems] = useState<ShopItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<ShopForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ShopItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api<{ items: ShopItem[] }>('/api/shop-items');
      setItems(res.items);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setFormOpen(true);
  };

  const openEdit = (item: ShopItem) => {
    setForm({
      id: item.id,
      name: item.name,
      description: item.description,
      price: String(item.price),
      imageUrl: item.imageUrl ?? '',
      stock: String(item.stock),
      unlimited: item.unlimited,
      enabled: item.enabled,
    });
    setFormOpen(true);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      name: form.name.trim(),
      description: form.description.trim(),
      price: Number(form.price),
      imageUrl: form.imageUrl.trim() || null,
      stock: Number(form.stock),
      unlimited: form.unlimited,
      enabled: form.enabled,
    };
    if (!payload.name) {
      toast.error('상품명을 입력하세요.');
      return;
    }
    setSaving(true);
    try {
      if (form.id) {
        await api(`/api/shop-items/${form.id}`, { method: 'PUT', body: payload });
        toast.success('상품이 수정되었습니다.');
      } else {
        await api('/api/shop-items', { method: 'POST', body: payload });
        toast.success('상품이 추가되었습니다.');
      }
      setFormOpen(false);
      await load();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const toggleEnabled = async (item: ShopItem) => {
    try {
      await api(`/api/shop-items/${item.id}`, { method: 'PUT', body: { enabled: !item.enabled } });
      await load();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api(`/api/shop-items/${deleteTarget.id}`, { method: 'DELETE' });
      toast.success('상품이 삭제되었습니다.');
      setDeleteTarget(null);
      await load();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="상점 관리"
        description="이용자가 Poke로 구매할 수 있는 상품을 관리합니다."
        actions={
          <Button onClick={openCreate}>
            <Plus className="h-4 w-4" /> 상품 추가
          </Button>
        }
      />

      {error ? <ErrorBanner message={error} onRetry={load} /> : null}

      {loading ? (
        <LoadingBlock />
      ) : items.length === 0 ? (
        <EmptyState title="등록된 상품이 없습니다" description="상품 추가 버튼으로 첫 상품을 등록하세요." />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {items.map((item) => (
            <div key={item.id} className="card-base flex flex-col overflow-hidden">
              <div className="flex h-36 items-center justify-center bg-slate-100">
                {item.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={item.imageUrl} alt={item.name} className="h-full w-full object-cover" />
                ) : (
                  <span className="text-xs text-slate-400">이미지 없음</span>
                )}
              </div>
              <div className="flex flex-1 flex-col p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-slate-900">{item.name}</h3>
                    <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">{item.description || '설명이 없습니다.'}</p>
                  </div>
                  <Badge tone={item.enabled ? 'green' : 'slate'}>{item.enabled ? '판매 중' : '판매 중지'}</Badge>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-2.5 text-center text-xs">
                  <div>
                    <p className="text-slate-500">가격</p>
                    <p className="mt-0.5 font-semibold text-slate-900">{formatNumber(item.price)}</p>
                  </div>
                  <div>
                    <p className="text-slate-500">재고</p>
                    <p className="mt-0.5 font-semibold text-slate-900">{item.unlimited ? '무제한' : `${formatNumber(item.stock)}개`}</p>
                  </div>
                  <div>
                    <p className="text-slate-500">판매량</p>
                    <p className="mt-0.5 font-semibold text-brand-700">{formatNumber(item.soldCount)}개</p>
                  </div>
                </div>
                <p className="mt-2 text-[11px] text-slate-400">등록일 {formatDate(item.createdAt)}</p>
                <div className="mt-4 flex gap-2">
                  <Button size="sm" variant="secondary" className="flex-1" onClick={() => openEdit(item)}>
                    <Pencil className="h-3.5 w-3.5" /> 수정
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => toggleEnabled(item)}>
                    {item.enabled ? '판매 중지' : '판매 시작'}
                  </Button>
                  <Button size="sm" variant="ghost" className="text-red-600 hover:bg-red-50" onClick={() => setDeleteTarget(item)}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={form.id ? '상품 수정' : '상품 추가'}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setFormOpen(false)} disabled={saving}>
              취소
            </Button>
            <Button type="submit" form="shop-form" loading={saving}>
              {form.id ? '수정 저장' : '상품 추가'}
            </Button>
          </>
        }
      >
        <form id="shop-form" onSubmit={submit} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="상품명" className="sm:col-span-2">
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={80} required />
          </Field>
          <Field label="상품 설명" className="sm:col-span-2">
            <TextArea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} maxLength={1000} />
          </Field>
          <Field label="상품 가격 (Poke)">
            <Input type="number" min={1} step={1} value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} required />
          </Field>
          <Field label="상품 이미지 URL" hint="http:// 또는 https://로 시작하는 이미지 주소">
            <Input value={form.imageUrl} onChange={(e) => setForm({ ...form, imageUrl: e.target.value })} placeholder="https://..." maxLength={1000} />
          </Field>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 sm:col-span-2">
            <Toggle
              checked={form.unlimited}
              onChange={(v) => setForm({ ...form, unlimited: v })}
              label="무제한 판매"
              description="재고 제한 없이 판매합니다."
            />
          </div>
          {!form.unlimited ? (
            <Field label="구매 가능 수량 (재고)" hint="구매 시 재고가 정확하게 차감됩니다.">
              <Input type="number" min={0} step={1} value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} required />
            </Field>
          ) : null}
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
            <Toggle checked={form.enabled} onChange={(v) => setForm({ ...form, enabled: v })} label="판매 활성화" description="끄면 상점에 표시되지 않습니다." />
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="상품 삭제"
        message={`"${deleteTarget?.name}" 상품을 삭제하시겠습니까? 이미 구매한 이용자의 인벤토리와 구매 기록은 그대로 유지됩니다.`}
        loading={deleting}
        onConfirm={confirmDelete}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  );
}
