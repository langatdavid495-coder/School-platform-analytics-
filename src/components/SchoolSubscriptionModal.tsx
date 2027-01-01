import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  History,
  Loader2,
  Lock,
  Printer,
  RefreshCw,
  School,
  Smartphone,
  Sparkles,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { trackEvent } from '../lib/firebase';
import {
  calculateSubscriptionBreakdown,
  getSchoolLearnerBreakdown,
  getSchoolSubscriptionStatus,
} from '../lib/storage';
import { SchoolData, SchoolSubscriptionPayment, SessionIdentity } from '../types/kirwa';
import { KirwaLogo } from './KirwaLogo';
import { Button } from './UI';

interface SchoolSubscriptionModalProps {
  isOpen: boolean;
  onClose: () => void;
  school: SchoolData;
  session: SessionIdentity;
  onSubscriptionUpdated: (updatedSchool: SchoolData) => void;
  initialReason?: 'expired' | 'renew' | 'manual';
}

const PRESET_DAYS = [
  { label: '15 Days', days: 15, tag: 'Half Month' },
  { label: '25 Days', days: 25, tag: 'Standard Period' },
  { label: '30 Days', days: 30, tag: '1 Month' },
  { label: '60 Days', days: 60, tag: '2 Months' },
  { label: '90 Days', days: 90, tag: 'Full Term' },
  { label: '180 Days', days: 180, tag: '2 Terms' },
  { label: '365 Days', days: 365, tag: 'Full Year' },
];

export function SchoolSubscriptionModal({
  isOpen,
  onClose,
  school,
  session,
  onSubscriptionUpdated,
  initialReason = 'manual',
}: SchoolSubscriptionModalProps) {
  const currentSub = useMemo(() => getSchoolSubscriptionStatus(school), [school]);
  const learnerBreakdown = useMemo(() => getSchoolLearnerBreakdown(school), [school]);
  const learnerCount = learnerBreakdown.total;

  // Active tab: renew wizard vs payment history
  const [activeTab, setActiveTab] = useState<'renew' | 'history'>('renew');
  // Step state: 1 = Notice & Q1, 2 = Days selector, 3 = Confirmation Q2, 4 = Mpesa Prompt, 5 = Success Receipt
  const [step, setStep] = useState<number>(1);
  const [days, setDays] = useState<number>(30);
  const [customDaysInput, setCustomDaysInput] = useState<string>('30');

  // Payment form state
  const [phone, setPhone] = useState<string>(() => {
    return school.hoe.phone || school.profile.phone || '';
  });
  const [loading, setLoading] = useState<boolean>(false);
  const [polling, setPolling] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [paymentRef, setPaymentRef] = useState<string | null>(null);
  const [confirmedPayment, setConfirmedPayment] = useState<SchoolSubscriptionPayment | null>(null);
  const [newExpiryDate, setNewExpiryDate] = useState<string>('');
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null);

  const pollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Reset steps when modal opens
  useEffect(() => {
    if (isOpen) {
      setErrorMsg(null);
      setLoading(false);
      setPolling(false);
      setPaymentRef(null);
      setConfirmedPayment(null);
      setCheckoutUrl(null);
      setActiveTab('renew');
      if (initialReason === 'expired') {
        setStep(1);
      } else if (step === 5) {
        setStep(1);
      }
      trackEvent('subscription_modal_open', {
        status: currentSub.status,
        reason: initialReason,
      });
    }
  }, [isOpen, initialReason]);

  // Cleanup polling timer on unmount
  useEffect(() => {
    return () => {
      if (pollIntervalRef.current) {
        clearInterval(pollIntervalRef.current);
      }
    };
  }, []);

  const feeBreakdown = useMemo(
    () => calculateSubscriptionBreakdown(learnerCount, days),
    [learnerCount, days],
  );
  const totalFee = feeBreakdown.payableKes;
  const perLearnerCost = feeBreakdown.perLearnerForPeriod;

  const paymentHistory = useMemo(() => {
    const raw = school.subscription?.history || [];
    return [...raw].sort(
      (a, b) => new Date(b.paidAt).getTime() - new Date(a.paidAt).getTime(),
    );
  }, [school.subscription?.history]);

  const targetExpiryFormatted = useMemo(() => {
    const baseMs =
      currentSub.status === 'active' && currentSub.expiresAt
        ? new Date(currentSub.expiresAt).getTime()
        : Date.now();
    const futureMs = baseMs + days * 24 * 60 * 60 * 1000;
    return new Date(futureMs).toLocaleDateString('en-KE', {
      weekday: 'short',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  }, [currentSub, days]);

  const handleSelectDays = (d: number) => {
    setDays(d);
    setCustomDaysInput(String(d));
  };

  const handleCustomDaysChange = (val: string) => {
    setCustomDaysInput(val);
    const num = parseInt(val, 10);
    if (!isNaN(num) && num > 0) {
      setDays(Math.min(730, Math.max(1, num)));
    }
  };

  const stopPolling = useCallback(() => {
    if (pollIntervalRef.current) {
      clearInterval(pollIntervalRef.current);
      pollIntervalRef.current = null;
    }
    setPolling(false);
  }, []);

  const handlePaymentSuccess = useCallback(
    (record: {
      reference: string;
      receipt?: string;
      amount: number;
      days: number;
      learnerCount: number;
      expiresAt?: string;
      paidAt?: string | null;
      channel?: string;
    }) => {
      stopPolling();
      const paidDate = record.paidAt || new Date().toISOString();
      const currentExpiryMs =
        school.subscription?.subscriptionEndsAt &&
        new Date(school.subscription.subscriptionEndsAt).getTime() > Date.now()
          ? new Date(school.subscription.subscriptionEndsAt).getTime()
          : Date.now();
      const calculatedExpiresAt =
        record.expiresAt ||
        new Date(currentExpiryMs + record.days * 24 * 60 * 60 * 1000).toISOString();

      const paymentItem: SchoolSubscriptionPayment = {
        reference: record.reference,
        receipt: record.receipt || record.reference,
        amount: record.amount,
        days: record.days,
        learnerCount: record.learnerCount,
        paidAt: paidDate,
        payerPhone: phone || '',
        payerEmail: session.email || '',
        channel: record.channel || 'mpesa',
      };

      const updatedSubscription = {
        status: 'active' as const,
        trialEndsAt: school.subscription?.trialEndsAt || currentSub.trialEndsAt,
        subscriptionEndsAt: calculatedExpiresAt,
        lastPayment: paymentItem,
        history: [
          ...(school.subscription?.history || []),
          { ...paymentItem, expiresAt: calculatedExpiresAt },
        ].slice(-25),
      };

      const updatedSchool: SchoolData = {
        ...school,
        subscription: updatedSubscription,
      };

      setConfirmedPayment(paymentItem);
      setNewExpiryDate(
        new Date(calculatedExpiresAt).toLocaleDateString('en-KE', {
          weekday: 'short',
          year: 'numeric',
          month: 'short',
          day: 'numeric',
        }),
      );
      trackEvent('subscription_payment_confirmed', {
        amount: record.amount,
        days: record.days,
        learners: record.learnerCount,
      });
      setStep(5);
      onSubscriptionUpdated(updatedSchool);
    },
    [currentSub.trialEndsAt, onSubscriptionUpdated, phone, school, session.email, stopPolling],
  );

  const startPolling = useCallback(
    (ref: string) => {
      stopPolling();
      setPolling(true);

      const checkStatus = async () => {
        try {
          const res = await fetch(`/api/school/subscription/${encodeURIComponent(ref)}`);
          if (!res.ok) return;
          const data = await res.json();
          if (data.ok && data.status === 'paid') {
            handlePaymentSuccess({
              reference: data.reference,
              receipt: data.receipt,
              amount: data.amount,
              days: data.days,
              learnerCount: data.learnerCount,
              expiresAt: data.expiresAt,
              paidAt: data.paidAt,
            });
          } else if (data.status === 'failed') {
            stopPolling();
            setErrorMsg(data.resultDesc || 'Payment was cancelled or could not be completed.');
          }
        } catch {
          // ignore network poll jitter
        }
      };

      // Poll immediately once, then every 2.5s
      void checkStatus();
      pollIntervalRef.current = setInterval(checkStatus, 2500);
    },
    [handlePaymentSuccess, stopPolling],
  );

  const handleSendMpesaPrompt = async () => {
    setErrorMsg(null);
    setLoading(true);
    setCheckoutUrl(null);

    try {
      const res = await fetch('/api/school/subscribe-paystack', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          schoolCode: school.code,
          schoolName: school.profile.name || school.name,
          days,
          learnerCount,
          phone,
          userEmail: session.email,
          method: 'mpesa',
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.ok) {
        setErrorMsg(data.error || 'Failed to initiate M-Pesa prompt.');
        setLoading(false);
        return;
      }

      setPaymentRef(data.reference);
      trackEvent('subscription_mpesa_initiated', {
        amount: totalFee,
        days,
        learners: learnerCount,
      });

      if (data.status === 'paid') {
        handlePaymentSuccess({
          reference: data.reference,
          receipt: data.receipt,
          amount: data.amount,
          days: data.days,
          learnerCount: data.learnerCount,
          expiresAt: data.expiresAt,
        });
      } else {
        startPolling(data.reference);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error reaching payment server.');
    } finally {
      setLoading(false);
    }
  };

  const handleOpenCheckoutLink = async () => {
    setErrorMsg(null);
    setLoading(true);

    try {
      const res = await fetch('/api/school/subscribe-paystack', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          schoolCode: school.code,
          schoolName: school.profile.name || school.name,
          days,
          learnerCount,
          phone,
          userEmail: session.email,
          method: 'checkout',
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.ok) {
        setErrorMsg(data.error || 'Failed to create Paystack checkout link.');
        setLoading(false);
        return;
      }

      setPaymentRef(data.reference);
      setCheckoutUrl(data.authorizationUrl);
      trackEvent('subscription_checkout_initiated', {
        amount: totalFee,
        days,
        learners: learnerCount,
      });
      startPolling(data.reference);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error reaching payment server.');
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-[#0F172A]/80 backdrop-blur-sm overflow-y-auto">
      <div className="relative w-full max-w-xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden my-auto animate-soft-in">
        {/* Header bar */}
        <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/80 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#1E3A8A] text-white shadow-sm">
              <School className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-[#111827]">
                School License &amp; Subscription
              </h2>
              <p className="text-xs text-slate-500">
                {school.profile.name || school.name} · Code: {school.code}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition-colors"
            aria-label="Close dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tab switcher */}
        <div className="flex border-b border-slate-100 bg-white px-6">
          <button
            type="button"
            onClick={() => setActiveTab('renew')}
            className={`mr-6 border-b-2 py-2.5 text-xs font-semibold select-none touch-manipulation transition-[color,border-color] duration-75 active:opacity-80 ${
              activeTab === 'renew'
                ? 'border-[#1E3A8A] text-[#1E3A8A]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            Renew / Activate License
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`inline-flex items-center gap-1.5 border-b-2 py-2.5 text-xs font-semibold select-none touch-manipulation transition-[color,border-color] duration-75 active:opacity-80 ${
              activeTab === 'history'
                ? 'border-[#1E3A8A] text-[#1E3A8A]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            Payment History{paymentHistory.length > 0 ? ` (${paymentHistory.length})` : ''}
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6">
          {/* HISTORY TAB */}
          {activeTab === 'history' && (
            <div className="space-y-4 animate-soft-in">
              <div>
                <h3 className="font-display text-base font-semibold text-[#111827]">
                  Verified License Receipts
                </h3>
                <p className="text-xs text-slate-500">
                  Review past school activations and re-print official receipt slips anytime.
                </p>
              </div>

              {paymentHistory.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-8 text-center">
                  <History className="mx-auto h-7 w-7 text-slate-300" />
                  <p className="mt-2 text-sm font-medium text-slate-700">
                    No subscription payments recorded yet
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Completed M-Pesa and Paystack activations will appear here with printable receipts.
                  </p>
                  <Button
                    variant="primary"
                    onClick={() => setActiveTab('renew')}
                    className="mt-4 bg-[#1E3A8A] hover:bg-[#172D6B] text-white"
                  >
                    Activate School License
                  </Button>
                </div>
              ) : (
                <div className="max-h-80 space-y-2.5 overflow-y-auto pr-1">
                  {paymentHistory.map((item) => (
                    <div
                      key={item.reference}
                      className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="font-display text-sm font-bold text-[#111827] tabular-nums">
                            KSh {item.amount.toLocaleString('en-KE')}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            · {item.days} days · {item.learnerCount} learners
                          </span>
                        </div>
                        <p className="font-mono text-[11px] text-slate-500 truncate">
                          Ref: {item.receipt || item.reference}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Paid {new Date(item.paidAt).toLocaleDateString('en-KE', {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })}
                          {item.expiresAt
                            ? ` · Valid until ${new Date(item.expiresAt).toLocaleDateString('en-KE', {
                                day: 'numeric',
                                month: 'short',
                                year: 'numeric',
                              })}`
                            : ''}
                        </p>
                      </div>
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setConfirmedPayment(item);
                          setNewExpiryDate(
                            item.expiresAt
                              ? new Date(item.expiresAt).toLocaleDateString('en-KE', {
                                  weekday: 'short',
                                  year: 'numeric',
                                  month: 'short',
                                  day: 'numeric',
                                })
                              : 'Recorded',
                          );
                          setActiveTab('renew');
                          setStep(5);
                        }}
                        className="shrink-0 border-slate-300 text-slate-700 hover:bg-slate-100 text-xs flex items-center gap-1.5"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        View Receipt
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* STEP 1: Notice & Question 1 */}
          {activeTab === 'renew' && step === 1 && (
            <div className="space-y-5 animate-soft-in">
              <div
                className={`p-4 rounded-xl border ${
                  currentSub.status === 'expired'
                    ? 'bg-rose-50/80 border-rose-200 text-rose-950'
                    : currentSub.status === 'trial'
                      ? 'bg-sky-50/80 border-sky-200 text-sky-950'
                      : 'bg-emerald-50/80 border-emerald-200 text-emerald-950'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div className="mt-0.5">
                    {currentSub.status === 'expired' ? (
                      <Lock className="h-5 w-5 text-rose-600" />
                    ) : (
                      <Clock className="h-5 w-5 text-[#1E3A8A]" />
                    )}
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-semibold">
                      {currentSub.status === 'expired'
                        ? 'School Subscription / Free Trial Has Ended'
                        : currentSub.status === 'trial'
                          ? `1-Month Free Trial Active (${currentSub.daysRemaining} days remaining)`
                          : `Active School License (${currentSub.daysRemaining} days remaining)`}
                    </p>
                    <p className="text-xs leading-relaxed text-slate-700">
                      {currentSub.status === 'expired'
                        ? 'Your 30-day free trial period has concluded. To keep entering marks, running schemes of work, printing merit broadsheets, and accessing AI exam generation, your school account activities require renewal.'
                        : `Your school workspace is currently active until ${new Date(currentSub.expiresAt).toLocaleDateString('en-KE', { month: 'short', day: 'numeric', year: 'numeric' })}. You can renew or extend anytime to prevent disruptions when the new term begins.`}
                    </p>
                  </div>
                </div>
              </div>

              {/* Transparent pricing info card */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#111827]">
                  <Sparkles className="h-4 w-4 text-[#1E3A8A]" />
                  <span>Fair Holiday-Exempt Pricing Ratio</span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Only pay for the exact days your school is open! Our constant rate is{' '}
                  <strong className="text-slate-900 font-semibold">
                    30 days = KSh 25 per learner
                  </strong>{' '}
                  (KSh 0.83/day). When school closes for holidays, you don't pay. Set any duration
                  from 15 days to a full year.
                </p>
              </div>

              {/* HOS Question 1 */}
              <div className="pt-2 text-center space-y-4">
                <p className="text-base font-semibold text-[#111827] text-balance">
                  Will you be ready to pay for the next round of school activities?
                </p>

                <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
                  <Button
                    variant="primary"
                    onClick={() => setStep(2)}
                    className="w-full sm:w-auto px-7 py-2.5 bg-[#1E3A8A] hover:bg-[#172D6B] text-white shadow-sm font-medium"
                  >
                    Yes
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={onClose}
                    className="w-full sm:w-auto px-7 py-2.5 border-slate-300 text-slate-700 hover:bg-slate-100"
                  >
                    No
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: Period Selection & Live Ratio Math */}
          {activeTab === 'renew' && step === 2 && (
            <div className="space-y-5 animate-soft-in">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-[#1E3A8A]">
                  Step 2 of 4 · Set Active Period
                </p>
                <h3 className="font-display text-lg font-semibold text-[#111827] mt-0.5">
                  How many days will your school be active?
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Exclude school holidays so your funds are never wasted. Choose a preset or enter
                  any custom number of days.
                </p>
              </div>

              {/* Locked Automatic Registered Learners Verification */}
              <div className="rounded-xl border border-[#E4E7EC] bg-[#F7F8FA] p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Users className="mt-0.5 h-4 w-4 text-[#1E3A8A] shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#111827]">
                        Registered Learners (Auto-Counted)
                      </p>
                      <p className="text-[11px] text-[#6B7280] leading-snug">
                        Automatically counted from school records. Cannot be edited manually.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 text-[#1E3A8A]">
                    <Lock className="h-3.5 w-3.5" />
                    <span className="font-mono text-sm font-bold tabular-nums text-[#111827]">
                      {learnerCount.toLocaleString('en-KE')}
                    </span>
                  </div>
                </div>

                {learnerBreakdown.classes.length > 0 ? (
                  <p className="border-t border-[#E4E7EC] pt-2 text-[11px] text-[#4B5563] leading-relaxed tabular-nums">
                    {learnerBreakdown.classes
                      .map((c) => `${c.name}: ${c.count}`)
                      .join(' · ')}
                  </p>
                ) : (
                  <p className="border-t border-amber-200 pt-2 text-[11px] font-medium text-amber-800">
                    No registered learners found yet. Add your students in the Students section first so the system can calculate your exact fee.
                  </p>
                )}
              </div>

              {/* Preset chips */}
              <div className="space-y-2">
                <label className="text-xs font-medium text-slate-700">Quick Select Duration:</label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {PRESET_DAYS.map((p) => {
                    const active = days === p.days;
                    return (
                      <button
                        key={p.days}
                        type="button"
                        onClick={() => handleSelectDays(p.days)}
                        className={`p-2.5 rounded-xl text-left border select-none touch-manipulation transition-[transform,border-color,background-color] duration-75 active:scale-[0.96] ${
                          active
                            ? 'border-[#1E3A8A] bg-[#EFF6FF] ring-1 ring-[#1E3A8A]/25'
                            : 'border-[#E4E7EC] bg-white hover:border-[#1E3A8A]/40 hover:bg-[#F7F8FA]'
                        }`}
                      >
                        <p
                          className={`text-xs font-semibold ${active ? 'text-[#1E3A8A]' : 'text-[#111827]'}`}
                        >
                          {p.label}
                        </p>
                        <p className="text-[10px] text-[#6B7280] mt-0.5">{p.tag}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Custom days input */}
              <div className="flex items-center gap-3">
                <label className="text-xs font-medium text-slate-700 shrink-0">
                  Or Custom Days:
                </label>
                <div className="relative flex-1">
                  <input
                    type="number"
                    min="1"
                    max="730"
                    value={customDaysInput}
                    onChange={(e) => handleCustomDaysChange(e.target.value)}
                    placeholder="Enter days (e.g. 45)"
                    className="w-full px-3 py-2 text-xs font-medium rounded-xl border border-[#D9DEE7] bg-white focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/20 focus:border-[#1E3A8A]"
                  />
                </div>
                <span className="text-xs text-slate-500 shrink-0">days</span>
              </div>

              {/* Strong Verified Calculation Breakdown Box */}
              <div className="rounded-xl border border-[#BFDBFE] bg-[#EFF6FF]/70 p-4 space-y-2">
                <div className="flex items-center justify-between text-[11px] text-[#4B5563]">
                  <span>Verified Rate (30 days)</span>
                  <span className="font-mono tabular-nums text-[#111827]">
                    KSh 25.00 / learner
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-[#4B5563]">
                  <span>Daily Rate per Learner (25 ÷ 30)</span>
                  <span className="font-mono tabular-nums text-[#111827]">
                    KSh {feeBreakdown.dailyRatePerLearner.toFixed(4)} / day
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-[#4B5563]">
                  <span>Cost per Learner ({feeBreakdown.days} days)</span>
                  <span className="font-mono tabular-nums text-[#111827]">
                    KSh {perLearnerCost.toFixed(2)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-[#4B5563]">
                  <span>Exact Formula</span>
                  <span className="font-mono tabular-nums text-[#111827]">
                    {learnerCount} × ({feeBreakdown.days}/30) × 25 = {feeBreakdown.rawTotal.toFixed(2)}
                  </span>
                </div>
                <div className="flex items-baseline justify-between pt-2 border-t border-[#BFDBFE]">
                  <div>
                    <p className="text-xs font-semibold text-[#111827]">
                      Final Payable Amount{feeBreakdown.capped ? ' (Max Cap)' : ''}
                    </p>
                    <p className="text-[11px] text-[#1E3A8A]">
                      Valid until {targetExpiryFormatted}
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="font-display text-2xl font-bold text-[#111827] tabular-nums">
                      KSh {totalFee.toLocaleString('en-KE')}
                    </span>
                  </div>
                </div>
              </div>

              {/* Actions */}
              <div className="flex items-center justify-between pt-2">
                <Button
                  variant="secondary"
                  onClick={() => setStep(1)}
                  className="border-slate-300 text-slate-700 hover:bg-slate-100"
                >
                  Back
                </Button>
                <Button
                  variant="primary"
                  disabled={learnerCount < 1}
                  onClick={() => setStep(3)}
                  className="bg-[#1E3A8A] hover:bg-[#172D6B] text-white px-5 shadow-sm font-medium"
                >
                  {learnerCount < 1 ? 'Register Learners First' : 'Next: Review & Confirm'}
                </Button>
              </div>
            </div>
          )}

          {/* STEP 3: Confirmation Question */}
          {activeTab === 'renew' && step === 3 && (
            <div className="space-y-5 animate-soft-in">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-[#1E3A8A]">
                  Step 3 of 4 · Principal Confirmation
                </p>
                <h3 className="font-display text-lg font-semibold text-[#111827] mt-0.5">
                  Confirm Subscription Payment
                </h3>
              </div>

              {/* Review card */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <span className="text-slate-500">School Name:</span>
                    <p className="font-semibold text-slate-900 truncate">
                      {school.profile.name || school.name}
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-500">School Code:</span>
                    <p className="font-semibold font-mono text-slate-900">{school.code}</p>
                  </div>
                  <div>
                    <span className="text-slate-500">Auto-Counted Learners:</span>
                    <p className="font-semibold text-slate-900 tabular-nums">
                      {learnerCount.toLocaleString('en-KE')} across {learnerBreakdown.classes.length} class{learnerBreakdown.classes.length === 1 ? '' : 'es'}
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-500">Duration Period:</span>
                    <p className="font-semibold text-slate-900 tabular-nums">{days} active days</p>
                  </div>
                  <div className="col-span-2 pt-2 border-t border-slate-200">
                    <span className="text-slate-500">Subscription Valid Until:</span>
                    <p className="font-semibold text-[#1E3A8A] text-sm">{targetExpiryFormatted}</p>
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900">Total Payable Amount:</span>
                  <span className="font-display text-xl font-bold text-[#111827] tabular-nums">
                    KSh {totalFee.toLocaleString('en-KE')}
                  </span>
                </div>
              </div>

              {/* HOS Question 2 */}
              <div className="p-4 rounded-xl border border-slate-200 bg-white text-center space-y-4">
                <p className="text-sm font-semibold text-[#111827] leading-relaxed text-balance">
                  Are you ready to pay{' '}
                  <span className="text-[#1E3A8A] font-bold tabular-nums">
                    KSh {totalFee.toLocaleString('en-KE')}
                  </span>{' '}
                  to unlock school account activities for {days} days (until{' '}
                  {targetExpiryFormatted})?
                </p>

                <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
                  <Button
                    variant="primary"
                    onClick={() => setStep(4)}
                    className="w-full sm:w-auto px-7 py-2.5 bg-[#1E3A8A] hover:bg-[#172D6B] text-white shadow-sm font-medium"
                  >
                    Yes
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => setStep(2)}
                    className="w-full sm:w-auto px-7 py-2.5 border-slate-300 text-slate-700 hover:bg-slate-100"
                  >
                    Decline
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* STEP 4: Smooth M-Pesa Prompt & PIN Entry */}
          {activeTab === 'renew' && step === 4 && (
            <div className="space-y-5 animate-soft-in">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-[#1E3A8A]">
                  Step 4 of 4 · Safaricom M-Pesa STK Push
                </p>
                <h3 className="font-display text-lg font-semibold text-[#111827] mt-0.5">
                  Receive Prompt on Your Phone
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Enter your M-Pesa number. A push notification will appear on your phone screen
                  immediately.
                </p>
              </div>

              {errorMsg && (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs leading-relaxed flex items-start gap-2">
                  <X className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
                  <div>
                    <p className="font-semibold">Payment Issue:</p>
                    <p>{errorMsg}</p>
                  </div>
                </div>
              )}

              {/* Mpesa phone input */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700 flex items-center justify-between">
                  <span>M-Pesa Safaricom Phone Number</span>
                  <span className="text-[11px] text-slate-400">e.g. 0722000000</span>
                </label>
                <div className="relative">
                  <Smartphone className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-emerald-600" />
                  <input
                    type="tel"
                    disabled={polling || loading}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="07XXXXXXXX"
                    className="w-full pl-10 pr-4 py-2.5 text-sm font-mono font-medium rounded-xl border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/20 focus:border-[#1E3A8A] disabled:bg-slate-100"
                  />
                </div>
              </div>

              {/* Prompt Polling State */}
              {polling ? (
                <div className="p-4 rounded-xl border border-emerald-300 bg-emerald-50/80 text-emerald-950 space-y-3">
                  <div className="flex items-start gap-3">
                    <Loader2 className="h-5 w-5 text-emerald-600 animate-spin shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="text-sm font-semibold">M-Pesa Prompt Sent to Your Phone</p>
                      <p className="text-xs text-emerald-800 leading-relaxed">
                        Look at your phone screen now. Enter your M-Pesa PIN and press{' '}
                        <strong>Yes / OK</strong> to confirm{' '}
                        <strong className="tabular-nums">
                          KSh {totalFee.toLocaleString('en-KE')}
                        </strong>
                        . Your school will unlock automatically once confirmed.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-emerald-200/60 text-[11px] text-emerald-900">
                    <span className="font-mono">Ref: {paymentRef}</span>
                    <button
                      type="button"
                      onClick={() => paymentRef && void startPolling(paymentRef)}
                      className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 hover:text-emerald-900"
                    >
                      <RefreshCw className="h-3 w-3" />
                      Verify Now
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <Button
                    variant="primary"
                    disabled={loading || !phone.trim()}
                    onClick={() => void handleSendMpesaPrompt()}
                    className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-medium shadow-sm flex items-center justify-center gap-2"
                  >
                    {loading ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Connecting to Safaricom / Paystack...
                      </>
                    ) : (
                      <>
                        <Smartphone className="h-4 w-4" />
                        Send M-Pesa Prompt (KSh {totalFee.toLocaleString('en-KE')})
                      </>
                    )}
                  </Button>

                  <div className="relative flex py-1 items-center">
                    <div className="flex-grow border-t border-slate-200"></div>
                    <span className="flex-shrink mx-3 text-[11px] text-slate-400 uppercase">
                      Or Alternative
                    </span>
                    <div className="flex-grow border-t border-slate-200"></div>
                  </div>

                  <Button
                    variant="secondary"
                    disabled={loading}
                    onClick={() => void handleOpenCheckoutLink()}
                    className="w-full py-2.5 border-slate-300 text-slate-700 hover:bg-slate-100 flex items-center justify-center gap-2 text-xs"
                  >
                    <Wallet className="h-3.5 w-3.5 text-slate-500" />
                    Pay via Paystack Hosted Link (Card / Bank / M-Pesa)
                  </Button>
                </div>
              )}

              {checkoutUrl && (
                <div className="p-3 rounded-xl border border-sky-200 bg-sky-50 text-sky-950 flex items-center justify-between gap-3 text-xs">
                  <span>Paystack checkout link generated:</span>
                  <a
                    href={checkoutUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-[#1E3A8A] hover:underline shrink-0"
                  >
                    Open Checkout <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              )}

              <div className="flex items-center justify-between pt-2">
                <Button
                  variant="secondary"
                  disabled={polling || loading}
                  onClick={() => setStep(3)}
                  className="border-slate-300 text-slate-700 hover:bg-slate-100"
                >
                  Back
                </Button>
                {polling && (
                  <Button
                    variant="secondary"
                    onClick={stopPolling}
                    className="border-slate-300 text-rose-600 hover:bg-rose-50"
                  >
                    Cancel / Retry
                  </Button>
                )}
              </div>
            </div>
          )}

          {/* STEP 5: Success & Printable Official Receipt */}
          {activeTab === 'renew' && step === 5 && confirmedPayment && (
            <div className="space-y-5 animate-soft-in">
              <div className="text-center space-y-2 py-2">
                <div className="inline-flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 shadow-sm">
                  <CheckCircle2 className="h-8 w-8" />
                </div>
                <h3 className="font-display text-xl font-bold text-[#111827]">
                  Payment Confirmed! School Unlocked!
                </h3>
                <p className="text-xs text-slate-600 max-w-sm mx-auto">
                  Your school account activities have been extended and unlocked until{' '}
                  <strong className="text-slate-900 font-semibold">{newExpiryDate}</strong>.
                </p>
              </div>

              {/* Printable Official Receipt Slip */}
              <div
                id="kirwa-subscription-receipt"
                className="rounded-xl border border-slate-200 bg-slate-50/90 p-4 space-y-3 font-sans text-xs text-slate-800"
              >
                <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                  <div>
                    <p className="font-bold text-sm text-[#111827]">
                      {school.profile.name || school.name}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Official License Activation Receipt
                    </p>
                  </div>
                  <span className="font-mono text-[11px] font-semibold text-emerald-700">
                    CONFIRMED · PAID
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div>
                    <span className="text-slate-500">School Code:</span>
                    <p className="font-semibold font-mono">{school.code}</p>
                  </div>
                  <div>
                    <span className="text-slate-500">Payment Reference:</span>
                    <p className="font-semibold font-mono">{confirmedPayment.reference}</p>
                  </div>
                  <div>
                    <span className="text-slate-500">Receipt Number:</span>
                    <p className="font-semibold font-mono">
                      {confirmedPayment.receipt || confirmedPayment.reference}
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-500">Date Paid:</span>
                    <p className="font-semibold">
                      {new Date(confirmedPayment.paidAt).toLocaleString('en-KE')}
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-500">Learners Covered:</span>
                    <p className="font-semibold">{confirmedPayment.learnerCount} Learners</p>
                  </div>
                  <div>
                    <span className="text-slate-500">Activated Period:</span>
                    <p className="font-semibold">{confirmedPayment.days} Days</p>
                  </div>
                  <div className="col-span-2 pt-1 border-t border-slate-200">
                    <span className="text-slate-500">New License Expiry Date:</span>
                    <p className="font-bold text-[#1E3A8A] text-xs">{newExpiryDate}</p>
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
                  <span className="font-bold text-slate-900">Amount Paid:</span>
                  <span className="font-display text-lg font-bold text-[#111827] tabular-nums">
                    KSh {confirmedPayment.amount.toLocaleString('en-KE')}
                  </span>
                </div>
              </div>

              {/* Action buttons */}
              <div className="flex flex-col sm:flex-row items-center gap-3 pt-2">
                <Button
                  variant="secondary"
                  onClick={() => window.print()}
                  className="w-full sm:w-auto flex-1 border-slate-300 text-slate-700 hover:bg-slate-100 flex items-center justify-center gap-2"
                >
                  <Printer className="h-4 w-4" />
                  Print Receipt Slip
                </Button>
                <Button
                  variant="primary"
                  onClick={onClose}
                  className="w-full sm:w-auto flex-1 bg-[#1E3A8A] hover:bg-[#172D6B] text-white shadow-sm font-medium"
                >
                  Continue to Workspace
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* Founder & Verified Platform Footer */}
        <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/70 px-6 py-3">
          <div className="flex items-center gap-2.5">
            <KirwaLogo size="sm" tone="teal" />
            <div>
              <p className="text-[11px] font-semibold text-[#111827]">
                Kirwa Analytics · Emmanuel Cheborge
              </p>
              <p className="text-[10px] text-slate-500">
                Secured by Paystack &amp; Safaricom M-Pesa
              </p>
            </div>
          </div>
          <span className="text-[10px] font-mono text-slate-400">
            KSh 25 / learner / 30d
          </span>
        </div>
      </div>
    </div>
  );
}
