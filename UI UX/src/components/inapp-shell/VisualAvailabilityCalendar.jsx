import React, { useState, useEffect, useMemo } from 'react';
import { ChevronLeft, ChevronRight, Minus, Plus, Calendar as CalendarIcon, AlertCircle } from 'lucide-react';

function toYmd(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getMonthGridBounds(year, monthIdx) {
  const firstDay = new Date(year, monthIdx, 1);
  const lastDay = new Date(year, monthIdx + 1, 0);
  return {
    firstDay,
    lastDay,
    startStr: toYmd(firstDay),
    endStr: toYmd(lastDay),
    leadingBlanks: firstDay.getDay(),
    daysInMonth: lastDay.getDate()
  };
}

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export default function VisualAvailabilityCalendar({
  slug,
  isPreview = false,
  mode = 'RANGE', // 'RANGE' | 'SINGLE_DATE'
  selectedOfferingId = null,
  checkIn,
  checkOut,
  quantity = 1,
  adults = 2,
  showGuestStepper = true,
  quantityLabel = 'Rooms',
  guestLabel = 'Guests',
  primaryColor = '#2F5219',
  onChangeDates,
  onChangeQuantity,
  onChangeAdults
}) {
  const initDate = useMemo(() => {
    if (checkIn && /^\d{4}-\d{2}-\d{2}$/.test(checkIn)) {
      const [y, m] = checkIn.split('-').map(Number);
      return new Date(y, m - 1, 1);
    }
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  }, []);

  const [viewYear, setViewYear] = useState(initDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(initDate.getMonth());
  const [availabilityMap, setAvailabilityMap] = useState({});
  const [loadingCal, setLoadingCal] = useState(false);
  const [rangeError, setRangeError] = useState('');

  const bounds = useMemo(() => getMonthGridBounds(viewYear, viewMonth), [viewYear, viewMonth]);
  const todayStr = useMemo(() => toYmd(new Date()), []);
  const currentMonthFloor = useMemo(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  }, []);
  const canGoPrevMonth =
    viewYear > currentMonthFloor.year ||
    (viewYear === currentMonthFloor.year && viewMonth > currentMonthFloor.month);

  useEffect(() => {
    if (!slug || isPreview) return undefined;
    let active = true;
    setLoadingCal(true);
    const params = new URLSearchParams({
      startDate: bounds.startStr,
      endDate: bounds.endStr,
      quantity: String(quantity || 1)
    });
    if (selectedOfferingId) params.set('offeringId', String(selectedOfferingId));

    fetch(`/api/v1/public/x/${slug}/availability?${params.toString()}`)
      .then((r) => r.json())
      .then((res) => {
        if (!active || !res?.success || !Array.isArray(res.days)) return;
        const nextMap = {};
        res.days.forEach((d) => {
          nextMap[d.date] = d;
        });
        setAvailabilityMap(nextMap);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingCal(false);
      });

    return () => { active = false; };
  }, [slug, isPreview, bounds.startStr, bounds.endStr, selectedOfferingId, quantity]);

  const prevMonth = () => {
    if (!canGoPrevMonth) return;
    setRangeError('');
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const nextMonth = () => {
    setRangeError('');
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleDateTap = (dateStr, cellInfo) => {
    setRangeError('');
    if (dateStr < todayStr) return;
    if (cellInfo?.soldOut) {
      setRangeError(`${dateStr} is sold out or blocked.`);
      return;
    }

    if (mode === 'SINGLE_DATE') {
      onChangeDates?.({ checkIn: dateStr, checkOut: dateStr });
      return;
    }

    // Free 2-tap RANGE selection starting from today onwards (no hardcoded 2-day preset):
    // 1st tap: select checkIn only and let user freely choose checkOut (or clear by tapping same checkIn again)
    if (checkIn && !checkOut && dateStr === checkIn) {
      onChangeDates?.({ checkIn: '', checkOut: '' });
      return;
    }

    if (!checkIn || (checkIn && checkOut) || dateStr < checkIn) {
      onChangeDates?.({ checkIn: dateStr, checkOut: '' });
      return;
    }

    // Prevent range spanning across any sold-out intermediate night
    const cur = new Date(`${checkIn}T00:00:00`);
    const end = new Date(`${dateStr}T00:00:00`);
    while (cur < end) {
      const ymd = toYmd(cur);
      if (availabilityMap[ymd]?.soldOut) {
        setRangeError(`Range cannot span sold-out date (${ymd}). Choose earlier check-out or new start date.`);
        return;
      }
      cur.setDate(cur.getDate() + 1);
    }

    onChangeDates?.({ checkIn, checkOut: dateStr });
  };

  const cells = useMemo(() => {
    const arr = [];
    for (let i = 0; i < bounds.leadingBlanks; i++) arr.push(null);
    for (let d = 1; d <= bounds.daysInMonth; d++) {
      const ymd = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      arr.push({ day: d, dateStr: ymd, info: availabilityMap[ymd] || null });
    }
    return arr;
  }, [bounds, viewYear, viewMonth, availabilityMap]);

  return (
    <div style={{ background: '#FFFFFF', borderRadius: '14px', border: '1px solid #E2E8F0', padding: '12px', boxSizing: 'border-box' }}>
      {/* Header Row */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <CalendarIcon size={15} color={primaryColor} />
          <span style={{ fontSize: '13.5px', fontWeight: 700, color: '#0F172A' }}>
            {MONTH_NAMES[viewMonth]} {viewYear}
          </span>
          {loadingCal && <span style={{ fontSize: '11px', color: '#64748B' }}>Syncing…</span>}
        </div>
        <div style={{ display: 'flex', gap: '4px' }}>
          <button
            type="button"
            aria-label="Previous month"
            disabled={!canGoPrevMonth}
            onClick={prevMonth}
            style={{
              width: '28px',
              height: '28px',
              borderRadius: '8px',
              border: '1px solid #E2E8F0',
              background: '#F8FAFC',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              opacity: canGoPrevMonth ? 1 : 0.4,
              cursor: canGoPrevMonth ? 'pointer' : 'not-allowed'
            }}
          >
            <ChevronLeft size={15} color="#334155" />
          </button>
          <button
            type="button"
            aria-label="Next month"
            onClick={nextMonth}
            style={{ width: '28px', height: '28px', borderRadius: '8px', border: '1px solid #E2E8F0', background: '#F8FAFC', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
          >
            <ChevronRight size={15} color="#334155" />
          </button>
        </div>
      </div>

      {/* Selected Dates Pill Row */}
      <div style={{ display: 'flex', gap: '6px', marginBottom: '10px' }}>
        <div style={{ flex: 1, background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '8px', padding: '6px 8px' }}>
          <div style={{ fontSize: '10px', fontWeight: 600, color: '#64748B', textTransform: 'uppercase' }}>
            {mode === 'RANGE' ? 'Check-In' : 'Date'}
          </div>
          <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#0F172A' }}>{checkIn || 'Select date'}</div>
        </div>
        {mode === 'RANGE' && (
          <div style={{ flex: 1, background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: '8px', padding: '6px 8px' }}>
            <div style={{ fontSize: '10px', fontWeight: 600, color: '#64748B', textTransform: 'uppercase' }}>Check-Out</div>
            <div style={{ fontSize: '12.5px', fontWeight: 700, color: checkOut ? '#0F172A' : '#64748B' }}>
              {checkOut || (checkIn ? 'Tap check-out' : 'Select date')}
            </div>
          </div>
        )}
      </div>

      {/* Weekday Headers */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '2px', marginBottom: '4px' }}>
        {WEEKDAYS.map((w) => (
          <div key={w} style={{ textAlign: 'center', fontSize: '10.5px', fontWeight: 700, color: '#94A3B8', padding: '2px 0' }}>
            {w}
          </div>
        ))}
      </div>

      {/* Days Matrix */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '3px' }}>
        {cells.map((cell, idx) => {
          if (!cell) return <div key={`empty_${idx}`} />;
          const { day, dateStr, info } = cell;
          const isPast = dateStr < todayStr;
          const soldOut = Boolean(info?.soldOut);
          const disabled = isPast || soldOut;
          const isStart = dateStr === checkIn;
          const isEnd = mode === 'RANGE' && dateStr === checkOut;
          const inRange = mode === 'RANGE' && checkIn && checkOut && dateStr > checkIn && dateStr < checkOut;

          let bg = 'transparent';
          let color = '#0F172A';
          if (isStart || isEnd) {
            bg = primaryColor;
            color = '#FFFFFF';
          } else if (inRange) {
            bg = `${primaryColor}20`;
            color = primaryColor;
          } else if (soldOut) {
            bg = '#FEF2F2';
            color = '#DC2626';
          } else if (isPast) {
            color = '#CBD5E1';
          }

          return (
            <button
              key={dateStr}
              type="button"
              disabled={disabled}
              aria-disabled={disabled}
              onClick={() => handleDateTap(dateStr, info)}
              title={isPast ? 'Past dates cannot be selected' : soldOut ? 'Sold out / Blocked' : info?.minRate ? `From ₹${info.minRate}` : dateStr}
              style={{
                height: '34px',
                borderRadius: isStart || isEnd ? '8px' : '6px',
                border: isStart || isEnd ? 'none' : '1px solid transparent',
                background: bg,
                color,
                fontSize: '12px',
                fontWeight: isStart || isEnd ? 700 : 500,
                textDecoration: soldOut ? 'line-through' : 'none',
                opacity: isPast ? 0.45 : 1,
                cursor: disabled ? 'not-allowed' : 'pointer',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 0
              }}
            >
              <span>{day}</span>
            </button>
          );
        })}
      </div>

      {rangeError && (
        <div style={{ marginTop: '8px', padding: '6px 8px', borderRadius: '8px', background: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C', fontSize: '11.5px', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <AlertCircle size={13} style={{ flexShrink: 0 }} />
          <span>{rangeError}</span>
        </div>
      )}

      {/* Legend */}
      <div style={{ display: 'flex', gap: '12px', marginTop: '8px', fontSize: '10.5px', color: '#64748B' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
          <span style={{ width: '8px', height: '8px', borderRadius: '2px', background: primaryColor }} /> Selected
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
          <span style={{ width: '8px', height: '8px', borderRadius: '2px', background: '#FEE2E2', border: '1px solid #FCA5A5' }} /> Sold Out / Blocked
        </span>
      </div>

      {/* Quantity & Guests Steppers */}
      <div style={{ display: 'flex', gap: '10px', marginTop: '10px', paddingTop: '10px', borderTop: '1px solid #F1F5F9' }}>
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: '#F8FAFC', padding: '6px 8px', borderRadius: '8px' }}>
          <span style={{ fontSize: '11.5px', fontWeight: 600, color: '#334155' }}>{quantityLabel}</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <button
              type="button"
              aria-label={`Decrease ${quantityLabel}`}
              onClick={() => onChangeQuantity?.(Math.max(1, quantity - 1))}
              style={{ width: '24px', height: '24px', borderRadius: '6px', border: '1px solid #CBD5E1', background: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
            >
              <Minus size={12} />
            </button>
            <strong style={{ fontSize: '12.5px', minWidth: '16px', textAlign: 'center' }}>{quantity}</strong>
            <button
              type="button"
              aria-label={`Increase ${quantityLabel}`}
              onClick={() => onChangeQuantity?.(Math.min(20, quantity + 1))}
              style={{ width: '24px', height: '24px', borderRadius: '6px', border: '1px solid #CBD5E1', background: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
            >
              <Plus size={12} />
            </button>
          </div>
        </div>

        {showGuestStepper && (
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: '#F8FAFC', padding: '6px 8px', borderRadius: '8px' }}>
            <span style={{ fontSize: '11.5px', fontWeight: 600, color: '#334155' }}>{guestLabel}</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <button
                type="button"
                aria-label={`Decrease ${guestLabel}`}
                onClick={() => onChangeAdults?.(Math.max(1, adults - 1))}
                style={{ width: '24px', height: '24px', borderRadius: '6px', border: '1px solid #CBD5E1', background: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
              >
                <Minus size={12} />
              </button>
              <strong style={{ fontSize: '12.5px', minWidth: '16px', textAlign: 'center' }}>{adults}</strong>
              <button
                type="button"
                aria-label={`Increase ${guestLabel}`}
                onClick={() => onChangeAdults?.(Math.min(20, adults + 1))}
                style={{ width: '24px', height: '24px', borderRadius: '6px', border: '1px solid #CBD5E1', background: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
              >
                <Plus size={12} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
