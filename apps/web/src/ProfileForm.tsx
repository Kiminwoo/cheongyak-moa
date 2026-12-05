import React, { useState } from 'react';
import { errorMessage } from '@cheongyak-moa/contracts';
import type { Profile } from '@cheongyak-moa/contracts';
import type { FormEvent } from 'react';
import { typeLabels } from './lib.js';

export function ProfileForm({
  profile: p,
  regions,
  today,
  onSave,
  onErase,
  onClose,
  offline,
}: {
  profile: Profile;
  regions: string[];
  today: string;
  onSave: (profile: unknown) => Promise<void>;
  onErase: () => Promise<void>;
  onClose: () => void;
  offline: boolean;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fd = new FormData(event.currentTarget);
    const profile = {
      ...Object.fromEntries(fd.entries()),
      regions: fd.getAll('regions'),
      types: fd.getAll('types'),
    };
    setBusy(true);
    setError('');
    try {
      await onSave(profile);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  async function erase() {
    if (!window.confirm('입력한 조건과 관심 공고를 삭제할까요? 공고 데이터는 유지됩니다.')) return;
    setBusy(true);
    try {
      await onErase();
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="dialog-top">
        <div>
          <p className="eyebrow">A LITTLE ABOUT YOU</p>
          <h2>어떤 집을 찾고 있나요?</h2>
        </div>
        <button className="close-dialog" aria-label="닫기" onClick={onClose}>
          ×
        </button>
      </div>
      <p className="dialog-description">
        희망 조건부터 가볍게 입력하세요.
        <br />
        자격 점검 정보는 필요한 경우에 추가해도 괜찮아요.
      </p>
      <form onSubmit={submit} aria-label="내 조건 입력">
        <fieldset disabled={busy || offline} className="form-fieldset">
          <section className="form-section">
            <h3>
              관심 지역 <span className="helper">· 복수 선택, 미선택 시 전국</span>
            </h3>
            <div className="region-picker">
              {regions.map((r) => (
                <label className="choice" key={r}>
                  <input
                    type="checkbox"
                    name="regions"
                    value={r}
                    defaultChecked={p.regions?.includes(r)}
                  />
                  <span>{r}</span>
                </label>
              ))}
            </div>
          </section>
          <section className="form-section">
            <h3>주거유형</h3>
            <div className="type-picker">
              {Object.entries(typeLabels).map(([v, label]) => (
                <label className="choice" key={v}>
                  <input
                    type="checkbox"
                    name="types"
                    value={v}
                    defaultChecked={p.types?.some((type) => type === v)}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </section>
          <section className="form-section">
            <h3>
              희망 예산 <span className="helper">· 만원 단위, 선택 입력</span>
            </h3>
            <div className="form-grid">
              {(
                [
                  ['saleBudget', '분양·매입 예산', '예: 60000 (6억원)'],
                  ['depositBudget', '임대 보증금', '예: 5000 (5천만원)'],
                  ['monthlyBudget', '월 임대료', '예: 50 (50만원)'],
                ] as const
              ).map(([name, label, placeholder]) => (
                <label key={name}>
                  {label}
                  <input
                    type="number"
                    inputMode="numeric"
                    name={name}
                    min="0"
                    max="10000000000"
                    step="1"
                    defaultValue={p[name] ?? ''}
                    placeholder={placeholder}
                  />
                </label>
              ))}
            </div>
            <p className="helper">
              가격 미확인 공고는 확인 대상으로 남겨요. 대출 가능액은 계산하지 않습니다.
            </p>
          </section>
          <section className="form-section">
            <h3>
              자격 사전점검 정보 <span className="helper">· 선택 입력</span>
            </h3>
            <div className="form-grid">
              <label>
                생년월일
                <input
                  type="date"
                  name="birthDate"
                  min="1900-01-01"
                  max={today}
                  defaultValue={p.birthDate || ''}
                />
              </label>
              <label>
                본인 주택 보유 여부
                <select name="housingOwned" defaultValue={p.housingOwned || 'unknown'}>
                  <option value="unknown">아직 입력하지 않을게요</option>
                  <option value="no">보유하고 있지 않아요</option>
                  <option value="yes">보유하고 있어요</option>
                </select>
              </label>
            </div>
            <p className="helper">
              현재는 가상 공고의 테스트 규칙에만 사용해요. 본인 보유 여부만으로 세대 무주택 자격을
              판정하지 않습니다.
            </p>
          </section>
          <div className="form-actions">
            <button type="button" className="secondary" onClick={onClose}>
              취소
            </button>
            <button className="primary" type="submit">
              {busy ? '저장 중…' : '조건 저장하고 찾아보기 →'}
            </button>
          </div>
        </fieldset>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
      </form>
      <div className="privacy-row">
        <p>
          입력 정보는 이 PC의 로컬 DB에 저장돼요.
          <br />
          공용 PC에서는 사용 후 삭제해 주세요.
        </p>
        <button className="danger" disabled={busy || offline} onClick={erase}>
          내 정보·관심 공고 삭제
        </button>
      </div>
    </>
  );
}
