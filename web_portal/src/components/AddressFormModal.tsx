import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { useSeloo } from '../context/SelooContext';
import type { Address } from '../types/seloo';

interface AddressFormModalProps {
  open: boolean;
  existing?: Address | null;
  onClose: () => void;
  onSaved?: (addr: Address) => void;
}

export const AddressFormModal: React.FC<AddressFormModalProps> = ({
  open,
  existing,
  onClose,
  onSaved,
}) => {
  const { user, saveAddress, showToast } = useSeloo();

  const [label, setLabel] = useState('المنزل');
  const [city, setCity] = useState('');
  const [district, setDistrict] = useState('');
  const [line, setLine] = useState('');
  const [receiverName, setReceiverName] = useState('');
  const [phone, setPhone] = useState('');
  const [isDefault, setIsDefault] = useState(true);

  useEffect(() => {
    if (!open) return;
    if (existing) {
      setLabel(existing.label);
      setCity(existing.city);
      setDistrict(existing.district);
      setLine(existing.line);
      setReceiverName(existing.receiverName);
      setPhone(existing.phone);
      setIsDefault(Boolean(existing.isDefault));
    } else {
      setLabel('المنزل');
      setCity('');
      setDistrict('');
      setLine('');
      setReceiverName(`${user.firstName} ${user.lastName}`.trim());
      setPhone(user.phone || '');
      setIsDefault(true);
    }
  }, [open, existing, user]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!city.trim() || !line.trim()) {
      showToast('أكمل المدينة والعنوان التفصيلي', 'error');
      return;
    }
    if (receiverName.trim().length < 3 || phone.trim().length < 8) {
      showToast('أدخل اسم المستلم ورقم هاتف صحيح', 'error');
      return;
    }
    const saved = saveAddress({
      id: existing?.id,
      label: label.trim() || 'المنزل',
      city: city.trim(),
      district: district.trim(),
      line: line.trim(),
      receiverName: receiverName.trim(),
      phone: phone.trim(),
      isDefault,
    });
    onSaved?.(saved);
    onClose();
  };

  const fieldCls =
    'rounded-xl border border-[#DCE3E0] bg-white px-3 py-2 text-sm text-[#1B1F1D] focus:border-[#7C3AED] focus:outline-none dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#F5F3FF]';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 dark:bg-black/75"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl space-y-3 dark:border dark:border-[#2D2354] dark:bg-[#130F24]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-base font-extrabold text-[#1B1F1D] dark:text-[#F5F3FF]">
            {existing ? 'تعديل العنوان' : 'إضافة عنوان جديد'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 dark:text-[#A79CC8] dark:hover:bg-[#221A40]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex gap-2">
          {['المنزل', 'العمل', 'آخر'].map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => setLabel(tag)}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold ${
                label === tag
                  ? 'bg-[#7C3AED] text-white dark:bg-[#5B2EFF]'
                  : 'border border-gray-200 bg-white text-[#1B1F1D] dark:border-[#342370] dark:bg-[#1B1536] dark:text-[#DDD6FE]'
              }`}
            >
              {tag}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <input
            type="text"
            required
            value={city}
            onChange={(e) => setCity(e.target.value)}
            placeholder="المدينة (صنعاء، عدن، تعز...)"
            className={fieldCls}
          />
          <input
            type="text"
            value={district}
            onChange={(e) => setDistrict(e.target.value)}
            placeholder="المديرية / الحي (اختياري)"
            className={fieldCls}
          />
        </div>

        <textarea
          required
          rows={2}
          value={line}
          onChange={(e) => setLine(e.target.value)}
          placeholder="العنوان التفصيلي (الشارع، المعلم القريب)"
          className={`w-full ${fieldCls}`}
        />

        <div className="grid grid-cols-2 gap-2">
          <input
            type="text"
            required
            value={receiverName}
            onChange={(e) => setReceiverName(e.target.value)}
            placeholder="اسم المستلم"
            className={fieldCls}
          />
          <input
            type="tel"
            required
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="رقم الهاتف"
            className={fieldCls}
          />
        </div>

        <label className="flex items-center gap-2 text-xs font-semibold text-[#1B1F1D] dark:text-[#F5F3FF]">
          <input
            type="checkbox"
            checked={isDefault}
            onChange={(e) => setIsDefault(e.target.checked)}
            className="h-4 w-4 accent-[#7C3AED]"
          />
          تعيين كعنوان افتراضي
        </label>

        <button
          type="submit"
          className="w-full rounded-xl bg-[#7C3AED] py-3 text-sm font-extrabold text-white hover:bg-[#5B21B6] dark:bg-[#5B2EFF]"
        >
          حفظ العنوان
        </button>
      </form>
    </div>
  );
};
