import React, { useCallback, useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { CheckCircle2, RefreshCw, ShieldAlert } from 'lucide-react';
import { getSparkFirebase } from '../v3/firebaseSparkClient';
import { formatNumber, writeSecurityLog, type VerifiedStaffProfile } from './rolePortalUtils';

interface CatalogAdminRow {
  id: string;
  title: string;
  imageUrl: string;
  basePriceSar: number;
  marginSar: number;
  marketerProfitSar: number;
  marketerUid: string;
  active: boolean;
  approvedByAdmin: boolean;
}

interface Props {
  profile: VerifiedStaffProfile;
}

export const CatalogApprovalScreen: React.FC<Props> = ({ profile }) => {
  const [filter, setFilter] = useState<'pending' | 'all'>('pending');
  const [rows, setRows] = useState<CatalogAdminRow[]>([]);
  const [drafts, setDrafts] = useState<Record<string, { marginSar: string; profitSar: string; active: boolean }>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const loadRows = useCallback(async () => {
    const ctx = getSparkFirebase();
    if (!ctx || !profile.isAdmin) return;
    setLoading(true);
    setError('');
    try {
      const q = filter === 'pending'
        ? query(collection(ctx.db, 'catalog'), where('active', '==', false), orderBy('createdAt', 'desc'), limit(40))
        : query(collection(ctx.db, 'catalog'), orderBy('createdAt', 'desc'), limit(40));
      const snap = await getDocs(q);
      const list = snap.docs.map((d) => {
        const x = d.data();
        return {
          id: d.id,
          title: String(x.title || ''),
          imageUrl: String(x.imageUrl || ''),
          basePriceSar: Number(x.basePriceSar ?? 0),
          marginSar: Number(x.marginSar ?? 0),
          marketerProfitSar: Number(x.marketerProfitSar ?? 0),
          marketerUid: String(x.marketerUid || ''),
          active: x.active === true,
          approvedByAdmin: x.approvedByAdmin === true,
        };
      });
      setRows(list);
      const initDrafts: Record<string, { marginSar: string; profitSar: string; active: boolean }> = {};
      for (const r of list) {
        initDrafts[r.id] = {
          marginSar: String(r.marginSar),
          profitSar: String(r.marketerProfitSar),
          active: r.active,
        };
      }
      setDrafts(initDrafts);
    } catch (err) {
      setError(String((err as Error)?.message || 'تعذّر تحميل منتجات الكتالوج'));
    } finally {
      setLoading(false);
    }
  }, [filter, profile.isAdmin]);

  useEffect(() => {
    void loadRows();
  }, [loadRows]);

  if (!profile.isAdmin) {
    return (
      <div className="rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 p-6 text-center space-y-2">
        <ShieldAlert className="h-8 w-8 text-rose-600 mx-auto" />
        <div className="text-sm font-black text-rose-800 dark:text-rose-200">
          اعتماد الكتالوج وتحديد هوامش المسوّقين محصور بالمدير الأعلى فقط
        </div>
      </div>
    );
  }

  const handleApprove = async (row: CatalogAdminRow) => {
    const ctx = getSparkFirebase();
    if (!ctx) return;
    const d = drafts[row.id];
    const marginSar = Math.max(0, Math.round((Number(d?.marginSar) || 0) * 100) / 100);
    const marketerProfitSar = Math.max(0, Math.round((Number(d?.profitSar) || 0) * 100) / 100);
    setError('');
    setMsg('');
    try {
      await updateDoc(doc(ctx.db, 'catalog', row.id), {
        marginSar,
        marketerProfitSar,
        active: d?.active ?? true,
        approvedByAdmin: true,
        approvedByUid: profile.uid,
        approvedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await writeSecurityLog(ctx.db, {
        type: 'catalog_approved',
        actorUid: profile.uid,
        details: { catalogId: row.id, marginSar, marketerProfitSar, active: d?.active ?? true },
      });
      setMsg(`تم اعتماد المنتج «${row.title}» وتحديث الهامش وربح المسوّق`);
      await loadRows();
    } catch (err) {
      setError(String((err as Error)?.message || 'تعذّر اعتماد المنتج'));
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black flex items-center gap-2">
            <CheckCircle2 className="h-5 w-5 text-violet-600" />
            اعتماد منتجات الكتالوج (الإدارة العليا)
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            تحديد هامش المتجر وربح المسوّق ونشر المنتجات المعتمدة للمتجر.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadRows()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-bold"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          تحديث
        </button>
      </div>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setFilter('pending')}
          className={`rounded-xl px-4 py-2 text-xs font-bold ${
            filter === 'pending' ? 'bg-violet-700 text-white' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800'
          }`}
        >
          بانتظار الاعتماد
        </button>
        <button
          type="button"
          onClick={() => setFilter('all')}
          className={`rounded-xl px-4 py-2 text-xs font-bold ${
            filter === 'all' ? 'bg-violet-700 text-white' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800'
          }`}
        >
          كل المنتجات
        </button>
      </div>

      {error && (
        <div className="rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 px-4 py-2.5 text-xs font-bold text-rose-700">
          {error}
        </div>
      )}
      {msg && (
        <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 px-4 py-2.5 text-xs font-bold text-emerald-700">
          {msg}
        </div>
      )}

      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-right">
            <thead className="bg-slate-50 dark:bg-slate-800/60">
              <tr>
                <th className="p-3">المنتج</th>
                <th className="p-3">السعر الأساسي</th>
                <th className="p-3">هامش المتجر (ر.س)</th>
                <th className="p-3">ربح المسوّق (ر.س)</th>
                <th className="p-3">نشر</th>
                <th className="p-3">إجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {rows.map((r) => {
                const dr = drafts[r.id] || { marginSar: String(r.marginSar), profitSar: String(r.marketerProfitSar), active: r.active };
                return (
                  <tr key={r.id}>
                    <td className="p-3">
                      <div className="flex items-center gap-2.5">
                        {r.imageUrl && <img src={r.imageUrl} alt={r.title} className="h-10 w-10 rounded-lg object-cover shrink-0" />}
                        <div>
                          <div className="font-bold">{r.title}</div>
                          <div className="text-[10px] text-slate-400 font-mono">{r.marketerUid || 'منتج إدارة'}</div>
                        </div>
                      </div>
                    </td>
                    <td className="p-3 font-bold">{formatNumber(r.basePriceSar)} ر.س</td>
                    <td className="p-3">
                      <input
                        type="number"
                        step="0.5"
                        min={0}
                        className="w-24 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1 text-xs"
                        value={dr.marginSar}
                        onChange={(e) =>
                          setDrafts((prev) => ({ ...prev, [r.id]: { ...dr, marginSar: e.target.value } }))
                        }
                      />
                    </td>
                    <td className="p-3">
                      <input
                        type="number"
                        step="0.5"
                        min={0}
                        className="w-24 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1 text-xs"
                        value={dr.profitSar}
                        onChange={(e) =>
                          setDrafts((prev) => ({ ...prev, [r.id]: { ...dr, profitSar: e.target.value } }))
                        }
                      />
                    </td>
                    <td className="p-3">
                      <input
                        type="checkbox"
                        checked={dr.active}
                        onChange={(e) =>
                          setDrafts((prev) => ({ ...prev, [r.id]: { ...dr, active: e.target.checked } }))
                        }
                      />
                    </td>
                    <td className="p-3">
                      <button
                        type="button"
                        onClick={() => void handleApprove(r)}
                        className="rounded-lg bg-violet-700 text-white px-3 py-1.5 text-[11px] font-bold"
                      >
                        حفظ واعتماد
                      </button>
                    </td>
                  </tr>
                );
              })}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-slate-400">لا توجد منتجات في هذه القائمة</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
