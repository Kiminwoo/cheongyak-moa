import React from 'react';

// 데이터를 기다리는 동안 실제 화면과 같은 틀(.workspace·.stats·.cards)을 회색 막대로 보여줍니다.
// 같은 클래스를 써서 화면 크기별 배치(responsive.css)를 그대로 따릅니다.
// public/index.html의 첫 화면 마크업도 이 구조와 맞춰 두었습니다.

const Bar = ({ className = '' }: { className?: string }) => (
  <span className={`sk ${className}`} aria-hidden="true" />
);

export function LinesSkeleton({ label, lines = 2 }: { label: string; lines?: number }) {
  return (
    <span className="sk-stack" role="status" aria-busy="true">
      <span className="sr-only">{label}</span>
      {Array.from({ length: lines }, (_, i) => (
        <Bar key={i} className={i === lines - 1 ? 'sk-w-60' : 'sk-w-90'} />
      ))}
    </span>
  );
}

function CardSkeleton() {
  return (
    <div className="card sk-card" aria-hidden="true">
      <span className="sk-row">
        <Bar className="sk-pill" />
        <Bar className="sk-pill" />
      </span>
      <Bar className="sk-h-lg sk-w-90" />
      <Bar className="sk-h-lg sk-w-60" />
      <span className="sk-stack">
        <Bar className="sk-w-75" />
        <Bar className="sk-w-45" />
      </span>
      <span className="sk-row sk-card-bottom">
        <Bar className="sk-w-30" />
        <Bar className="sk-button" />
      </span>
    </div>
  );
}

export function WorkspaceSkeleton() {
  return (
    <div className="workspace" role="status" aria-busy="true">
      <span className="sr-only">청약 정보를 불러오고 있어요</span>
      <aside className="sidebar sk-sidebar" aria-hidden="true">
        <Bar className="sk-h-lg sk-w-60" />
        <Bar className="sk-w-90" />
        <Bar className="sk-w-75" />
        <Bar className="sk-block" />
        <Bar className="sk-w-45" />
        <span className="sk-row sk-wrap">
          <Bar className="sk-pill" />
          <Bar className="sk-pill" />
          <Bar className="sk-pill" />
        </span>
        <Bar className="sk-w-45" />
        <span className="sk-row sk-wrap">
          <Bar className="sk-pill" />
          <Bar className="sk-pill" />
        </span>
      </aside>
      <section className="results" aria-hidden="true">
        <div className="sk-stack sk-heading">
          <Bar className="sk-h-sm sk-w-20" />
          <Bar className="sk-h-xl sk-w-45" />
          <Bar className="sk-w-60" />
        </div>
        <div className="stats">
          {[0, 1, 2].map((i) => (
            <div className="stat" key={i}>
              <span className="sk-stack sk-grow">
                <Bar className="sk-h-sm sk-w-60" />
                <Bar className="sk-h-xl sk-w-30" />
              </span>
            </div>
          ))}
        </div>
        <Bar className="sk-toolbar" />
        <div className="cards">
          {Array.from({ length: 6 }, (_, i) => (
            <CardSkeleton key={i} />
          ))}
        </div>
      </section>
    </div>
  );
}

/** 로그인 확인 전처럼 헤더·히어로까지 아직 없을 때 쓰는 전체 화면 스켈레톤. */
export function PageSkeleton() {
  return (
    <>
      <header className="header" aria-hidden="true">
        <div className="header-inner">
          <Bar className="sk-brand" />
          <Bar className="sk-nav" />
        </div>
      </header>
      <main className="container">
        <Bar className="sk-hero" />
        <WorkspaceSkeleton />
      </main>
    </>
  );
}
