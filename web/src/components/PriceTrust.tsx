import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ErrorState, Modal } from '@/components/ui';
import { api } from '@/lib/api';
import { formatINR } from '@/lib/format';
import { useAuth, useToasts } from '@/store';
import type { PriceReport, ShopDetail } from '@/types';

export function PriceFreshness({ confirmedAt }: { confirmedAt?: string }) {
  const time = confirmedAt ? new Date(confirmedAt).getTime() : NaN;
  const days = Math.max(0, Math.floor((Date.now() - time) / 86_400_000));
  const valid = Number.isFinite(time);
  return <p className={`mt-1 text-xs ${!valid || days > 30 ? 'text-amber-700 dark:text-amber-400' : 'text-ink-500 dark:text-slate-400'}`}>
    {!valid ? 'Price not yet confirmed by owner' : `Price confirmed ${days === 0 ? 'today' : `${days} day${days === 1 ? '' : 's'} ago`}`}
    {valid && days > 30 && ' · Check with the shop'}
  </p>;
}

export function ReportPriceButton({ shopId, itemId, itemName }: { shopId: string; itemId: string; itemName: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [observedPrice, setObservedPrice] = useState('');
  const user = useAuth((state) => state.user);
  const push = useToasts((state) => state.push);
  const report = useMutation({
    mutationFn: () => api.post(`/shops/${shopId}/price-reports`, { itemId, reason, observedPrice: observedPrice === '' ? undefined : Number(observedPrice) }),
    onSuccess: () => { setOpen(false); setReason(''); setObservedPrice(''); push('Price report sent to the shop owner.', 'success'); },
  });
  return <>
    <button type="button" className="mt-2 text-xs text-brand-600 hover:underline" onClick={() => { report.reset(); setOpen(true); }}>Report incorrect price</button>
    <Modal open={open} onClose={() => setOpen(false)} title="Report incorrect price">
      {!user ? <p>Please <Link to="/login" className="text-brand-600 underline">sign in</Link> to report a price.</p> :
        <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); report.mutate(); }}>
          <p className="text-sm">{itemName}</p>
          <label className="label">Price you observed (₹, optional)
            <input className="input mt-1" type="number" min="0" max="10000000" step="0.01" value={observedPrice} onChange={(event) => setObservedPrice(event.target.value)} />
          </label>
          <label className="label">What was incorrect?
            <textarea className="input mt-1" required minLength={5} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} />
          </label>
          {report.isError && <p role="alert" className="text-sm text-rose-600">{report.error.message}</p>}
          <button className="btn-primary btn-md" disabled={report.isPending}>{report.isPending ? 'Sending…' : 'Send report'}</button>
        </form>}
    </Modal>
  </>;
}

export function OwnerPriceTrust({ shop, hasUnsavedPrices, onConfirmed }: { shop: ShopDetail; hasUnsavedPrices: boolean; onConfirmed: (shop: ShopDetail) => void }) {
  const qc = useQueryClient();
  const push = useToasts((state) => state.push);
  const reports = useQuery({ queryKey: ['price-reports', shop.id], queryFn: async () => (await api.get<PriceReport[]>(`/shops/${shop.id}/price-reports`)).data });
  const confirm = useMutation({
    mutationFn: async () => (await api.post<ShopDetail>(`/shops/${shop.id}/prices/confirm`)).data,
    onSuccess: (updated) => {
      onConfirmed(updated);
      void qc.invalidateQueries({ queryKey: ['my-shops'] });
      void qc.invalidateQueries({ queryKey: ['shop', shop.slug] });
      void qc.invalidateQueries({ queryKey: ['compare'] });
      push('All saved prices confirmed.', 'success');
    },
  });
  const resolve = useMutation({
    mutationFn: (id: string) => api.put(`/shops/${shop.id}/price-reports/${id}/resolve`, {}),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['price-reports', shop.id] }),
  });
  return <section className="card space-y-4 p-5">
    <h3 className="font-semibold">Price accuracy</h3>
    <p className="text-sm text-ink-500">Confirm that your saved prices are still current. Review customer reports and correct your price list before resolving them.</p>
    <button type="button" className="btn-secondary btn-md" disabled={confirm.isPending || hasUnsavedPrices || shop.pricing.items.length === 0} onClick={() => confirm.mutate()}>
      {confirm.isPending ? 'Confirming…' : 'Confirm all saved prices'}
    </button>
    {hasUnsavedPrices && <p className="text-xs text-amber-700">Save your price changes before confirming.</p>}
    {(confirm.isError || resolve.isError) && <p role="alert" className="text-sm text-rose-600">{confirm.error?.message ?? resolve.error?.message}</p>}
    {reports.isLoading ? <p className="text-sm">Loading price reports…</p> : reports.isError ? <ErrorState message="Could not load price reports." onRetry={() => void reports.refetch()} /> : <>
      <h4 className="text-sm font-semibold">Customer price reports ({reports.data?.length ?? 0})</h4>
      {(reports.data ?? []).map((record) => <article key={record.id} className="rounded-lg border border-ink-200 p-3 text-sm">
        <p className="font-medium">{record.itemName}</p>
        <p>Listed: {formatINR(record.listedPrice)}{record.observedPrice !== undefined && ` · Reported: ${formatINR(record.observedPrice)}`}</p>
        <p className="my-2">{record.reason}</p>
        <button type="button" className="btn-secondary btn-sm" disabled={resolve.isPending} onClick={() => resolve.mutate(record.id)}>Mark resolved</button>
      </article>)}
    </>}
  </section>;
}
