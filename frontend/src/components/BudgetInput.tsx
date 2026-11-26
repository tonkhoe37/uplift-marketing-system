import { InputNumber, Radio, Space } from 'antd';
import type { Budget } from '../api/types';

interface Props {
  value?: Budget;
  onChange?: (value: Budget) => void;
  maxK: number;
  disabled?: boolean;
}

/** Hạn mức đặt theo số suất (k) hoặc theo % khách đủ điều kiện (k_pct). Luôn đúng MỘT trường khác null. */
export function BudgetInput({ value, onChange, maxK, disabled }: Props) {
  const mode: 'k' | 'k_pct' = value?.k !== null && value?.k !== undefined ? 'k' : 'k_pct';

  const switchMode = (next: 'k' | 'k_pct') => {
    if (next === mode) return;
    onChange?.(next === 'k' ? { k: 50, k_pct: null } : { k: null, k_pct: 20 });
  };

  return (
    <Space direction="vertical" size={8} style={{ width: '100%' }}>
      <Radio.Group
        value={mode}
        disabled={disabled}
        onChange={(e) => switchMode(e.target.value as 'k' | 'k_pct')}
        optionType="button"
        options={[
          { value: 'k_pct', label: 'Theo % khách đủ điều kiện' },
          { value: 'k', label: 'Theo số suất' },
        ]}
      />
      {mode === 'k' ? (
        <Space>
        <InputNumber
          value={value?.k ?? null}
          min={1}
          max={maxK}
          precision={0}
          step={10}
          disabled={disabled}
          style={{ width: 160 }}
          onChange={(v) => onChange?.({ k: typeof v === 'number' ? v : null, k_pct: null })}
        />
        <span>suất</span>
        </Space>
      ) : (
        <Space>
        <InputNumber
          value={value?.k_pct ?? null}
          min={0.01}
          max={100}
          precision={2}
          step={5}
          disabled={disabled}
          style={{ width: 160 }}
          onChange={(v) => onChange?.({ k: null, k_pct: typeof v === 'number' ? v : null })}
        />
        <span>% khách đủ điều kiện</span>
        </Space>
      )}
    </Space>
  );
}

/** Rule kiểm tra cho antd Form, giống quy tắc của Backend (mục C2). */
export function budgetValidator(maxK: number) {
  return (_: unknown, value: Budget | undefined) => {
    if (!value) return Promise.reject(new Error('Vui lòng đặt hạn mức.'));
    const hasK = value.k !== null && value.k !== undefined;
    const hasPct = value.k_pct !== null && value.k_pct !== undefined;
    if (hasK === hasPct) return Promise.reject(new Error('Chỉ đặt hạn mức theo một cách: số suất hoặc phần trăm.'));
    if (hasK && (!Number.isInteger(value.k) || (value.k as number) < 1 || (value.k as number) > maxK)) {
      return Promise.reject(new Error(`Số suất phải là số nguyên từ 1 đến ${maxK}.`));
    }
    if (hasPct && (!((value.k_pct as number) > 0) || (value.k_pct as number) > 100)) {
      return Promise.reject(new Error('Phần trăm phải lớn hơn 0 và không quá 100.'));
    }
    return Promise.resolve();
  };
}
