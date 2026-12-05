import React from 'react';
import type { MatchedNotice } from '@cheongyak-moa/contracts';
import type { CalendarCell } from './lib.js';
import { shortDate, calendarCells, shiftMonth } from './lib.js';

export function Calendar({
  month,
  onMonth,
  today,
  notices,
  onDetail,
}: {
  month: string;
  onMonth: (month: string) => void;
  today: string;
  notices: MatchedNotice[];
  onDetail: (id: string) => void;
}) {
  const cells = calendarCells(month, notices),
    [y, m] = month.split('-');
  const events = cells.filter((c): c is CalendarCell => !!c?.events.length);
  return (
    <section aria-label="청약 일정">
      <div className="calendar-tools">
        <button onClick={() => onMonth(shiftMonth(month, -1))} aria-label="이전 달">
          ←
        </button>
        <h3>
          {y}년 {Number(m)}월
        </h3>
        <button onClick={() => onMonth(shiftMonth(month, 1))} aria-label="다음 달">
          →
        </button>
        <button onClick={() => onMonth(today.slice(0, 7))}>이번 달</button>
      </div>
      <div className="calendar-grid desktop-calendar">
        {['일', '월', '화', '수', '목', '금', '토'].map((day) => (
          <div className="calendar-head" key={day}>
            {day}
          </div>
        ))}
        {cells.map((c, i) =>
          c ? (
            <div key={c.date} className={`calendar-day ${c.date === today ? 'today-cell' : ''}`}>
              <span>{c.day}</span>
              {c.events.map(({ n, label, end }) => (
                <button
                  key={n.id + label}
                  className={`calendar-event ${end ? 'end' : ''}`}
                  onClick={() => onDetail(n.id)}
                  title={`${label} · ${n.title}`}
                >
                  {label} · {n.title}
                </button>
              ))}
            </div>
          ) : (
            <div key={`empty-${i}`} className="calendar-day calendar-empty" />
          ),
        )}
      </div>
      <div className="mobile-agenda">
        {events.length ? (
          events.map((c) => (
            <section className="agenda-date" key={c.date}>
              <h4>
                {shortDate(c.date)}{' '}
                <span>
                  {
                    ['일', '월', '화', '수', '목', '금', '토'][
                      new Date(`${c.date}T00:00:00Z`).getUTCDay()
                    ]
                  }
                  요일
                </span>
                {c.date === today && <span className="badge green">오늘</span>}
              </h4>
              {c.events.map(({ n, label, end }) => (
                <button className="agenda-event" key={n.id + label} onClick={() => onDetail(n.id)}>
                  <span className={`badge ${end ? 'amber' : 'green'}`}>{label}</span>
                  <strong>{n.title}</strong>
                  <span aria-hidden="true">↗</span>
                </button>
              ))}
            </section>
          ))
        ) : (
          <div className="empty">
            <p>이 달에는 확인된 접수 일정이 없어요.</p>
          </div>
        )}
      </div>
      <p className="helper">
        시작일과 마감일만 표시해요. 접수시간과 공급유형별 상세 일정은 공식 원문을 확인해 주세요.
        미확인 일정은 표시하지 않습니다.
      </p>
    </section>
  );
}
