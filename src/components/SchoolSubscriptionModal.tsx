import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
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
import {
  calculateSubscriptionFee,
  countSchoolLearners,
  getSchoolSubscriptionStatus,
} from '../lib/storage';
import { SchoolData, SchoolSubscriptionPayment, SessionIdentity } from '../types/kirwa';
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
  const registeredLearners = useMemo(() => countSchoolLearners(school), [school]);

  // Step state: 1 = Notice & Q1, 2 = Days selector, 3 = Confirmation Q2, 4 = Mpesa Prompt, 5 = Success Receipt
  const [step, setStep] = useState<number>(1);
  const [days, setDays] = useState<number>(30);
  const [customDaysInput, setCustomDaysInput] = useState<string>('30');
  const [learnerCount, setLearnerCount] = useState<number>(() => Math.max(1, registeredLearners));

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

  // Sync learner count if school changes
  useEffect(() => {
    if (registeredLearners > 0) {
      setLearnerCount(registeredLearners);
    }
  }, [registeredLearners]);

  // Reset steps when modal opens
  useEffect(() => {
    if (isOpen) {
      setErrorMsg(null);
      setLoading(false);
      setPolling(false);
      setPaymentRef(null);
      setConfirmedPayment(null);
      setCheckoutUrl(null);
      if (initialReason === 'expired') {
        setStep(1);
      } else if (step === 5) {
        setStep(1);
      }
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

  const totalFee = useMemo(() => {
    return calculateSubscriptionFee(learnerCount, days);
  }, [learnerCount, days]);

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
      startPolling(data.reference);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error reaching payment server.');
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-[#071522]/80 backdrop-blur-sm overflow-y-auto">
      <div className="relative w-full max-w-xl rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden my-auto animate-soft-in">
        {/* Header bar */}
        <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/80 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0B6B7C] text-white shadow-sm">
              <School className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-[#0B1D2E]">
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

        {/* Modal Body */}
        <div className="p-6">
          {/* STEP 1: Notice & Question 1 */}
          {step === 1 && (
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
                      <Clock className="h-5 w-5 text-[#0B6B7C]" />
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
                <div className="flex items-center gap-2 text-xs font-semibold text-[#0B1D2E]">
                  <Sparkles className="h-4 w-4 text-[#0B6B7C]" />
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
                <p className="text-base font-semibold text-[#0B1D2E] text-balance">
                  Will you be ready to pay for the next round of school activities?
                </p>

                <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
                  <Button
                    variant="primary"
                    onClick={() => setStep(2)}
                    className="w-full sm:w-auto px-7 py-2.5 bg-[#0B6B7C] hover:bg-[#084D59] text-white shadow-sm font-medium"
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
          {step === 2 && (
            <div className="space-y-5 animate-soft-in">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-[#0B6B7C]">
                  Step 2 of 4 · Set Active Period
                </p>
                <h3 className="font-display text-lg font-semibold text-[#0B1D2E] mt-0.5">
                  How many days will your school be active?
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Exclude school holidays so your funds are never wasted. Choose a preset or enter
                  any custom number of days.
                </p>
              </div>

              {/* Registered Learners configuration */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 flex items-center justify-between gap-4">
                <div className="flex items-center gap-2.5">
                  <Users className="h-4 w-4 text-[#0B6B7C]" />
                  <div>
                    <p className="text-xs font-semibold text-slate-900">Total Learners</p>
                    <p className="text-[11px] text-slate-500">
                      {registeredLearners > 0
                        ? `${registeredLearners} registered across all classes`
                        : 'No learners registered yet (enter estimated)'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <input
                    type="number"
                    min="1"
                    max="10000"
                    value={learnerCount}
                    onChange={(e) =>
                      setLearnerCount(Math.max(1, parseInt(e.target.value, 10) || 1))
                    }
                    className="w-20 px-2 py-1 text-right text-xs font-semibold font-mono rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-[#0B6B7C]/20 focus:border-[#0B6B7C]"
                  />
                  <span className="text-xs text-slate-500">learners</span>
                </div>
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
                        className={`p-2.5 rounded-xl text-left border transition-all ${
                          active
                            ? 'border-[#0B6B7C] bg-[#0B6B7C]/10 ring-2 ring-[#0B6B7C]/20'
                            : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <p
                          className={`text-xs font-semibold ${active ? 'text-[#0B6B7C]' : 'text-slate-900'}`}
                        >
                          {p.label}
                        </p>
                        <p className="text-[10px] text-slate-500 mt-0.5">{p.tag}</p>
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
                    className="w-full px-3 py-2 text-xs font-medium rounded-xl border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-[#0B6B7C]/20 focus:border-[#0B6B7C]"
                  />
                </div>
                <span className="text-xs text-slate-500 shrink-0">days</span>
              </div>

              {/* Live Calculation Display Box */}
              <div className="rounded-xl border border-[#0B6B7C]/30 bg-[#0B6B7C]/5 p-4 space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-600">
                  <span>Calculation Formula:</span>
                  <span className="font-mono text-[11px] text-slate-700">
                    {learnerCount} learners × ({days}/30) × KSh 25
                  </span>
                </div>
                <div className="flex items-baseline justify-between pt-1 border-t border-[#0B6B7C]/15">
                  <div>
                    <p className="text-xs text-slate-500">Calculated Activation Fee:</p>
                    <p className="text-[11px] text-[#0B6B7C]">Valid until {targetExpiryFormatted}</p>
                  </div>
                  <div className="text-right">
                    <span className="font-display text-2xl font-bold text-[#0B1D2E] tabular-nums">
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
                  onClick={() => setStep(3)}
                  className="bg-[#0B6B7C] hover:bg-[#084D59] text-white px-5 shadow-sm font-medium"
                >
                  Next: Review &amp; Confirm
                </Button>
              </div>
            </div>
          )}

          {/* STEP 3: Confirmation Question */}
          {step === 3 && (
            <div className="space-y-5 animate-soft-in">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-[#0B6B7C]">
                  Step 3 of 4 · Principal Confirmation
                </p>
                <h3 className="font-display text-lg font-semibold text-[#0B1D2E] mt-0.5">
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
                    <span className="text-slate-500">Learners Covered:</span>
                    <p className="font-semibold text-slate-900">{learnerCount} registered</p>
                  </div>
                  <div>
                    <span className="text-slate-500">Duration Period:</span>
                    <p className="font-semibold text-slate-900">{days} active days</p>
                  </div>
                  <div className="col-span-2 pt-2 border-t border-slate-200">
                    <span className="text-slate-500">Subscription Valid Until:</span>
                    <p className="font-semibold text-[#0B6B7C] text-sm">{targetExpiryFormatted}</p>
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900">Total Payable Amount:</span>
                  <span className="font-display text-xl font-bold text-[#0B1D2E] tabular-nums">
                    KSh {totalFee.toLocaleString('en-KE')}
                  </span>
                </div>
              </div>

              {/* HOS Question 2 */}
              <div className="p-4 rounded-xl border border-slate-200 bg-white text-center space-y-4">
                <p className="text-sm font-semibold text-[#0B1D2E] leading-relaxed text-balance">
                  Are you ready to pay{' '}
                  <span className="text-[#0B6B7C] font-bold tabular-nums">
                    KSh {totalFee.toLocaleString('en-KE')}
                  </span>{' '}
                  to unlock school account activities for {days} days (until{' '}
                  {targetExpiryFormatted})?
                </p>

                <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
                  <Button
                    variant="primary"
                    onClick={() => setStep(4)}
                    className="w-full sm:w-auto px-7 py-2.5 bg-[#0B6B7C] hover:bg-[#084D59] text-white shadow-sm font-medium"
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
          {step === 4 && (
            <div className="space-y-5 animate-soft-in">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-[#0B6B7C]">
                  Step 4 of 4 · Safaricom M-Pesa STK Push
                </p>
                <h3 className="font-display text-lg font-semibold text-[#0B1D2E] mt-0.5">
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
                    className="w-full pl-10 pr-4 py-2.5 text-sm font-mono font-medium rounded-xl border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-[#0B6B7C]/20 focus:border-[#0B6B7C] disabled:bg-slate-100"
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
                    className="inline-flex items-center gap-1 font-semibold text-[#0B6B7C] hover:underline shrink-0"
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
          {step === 5 && confirmedPayment && (
            <div className="space-y-5 animate-soft-in">
              <div className="text-center space-y-2 py-2">
                <div className="inline-flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 shadow-sm">
                  <CheckCircle2 className="h-8 w-8" />
                </div>
                <h3 className="font-display text-xl font-bold text-[#0B1D2E]">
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
                    <p className="font-bold text-sm text-[#0B1D2E]">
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
                    <p className="font-bold text-[#0B6B7C] text-xs">{newExpiryDate}</p>
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
                  <span className="font-bold text-slate-900">Amount Paid:</span>
                  <span className="font-display text-lg font-bold text-[#0B1D2E] tabular-nums">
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
                  className="w-full sm:w-auto flex-1 bg-[#0B6B7C] hover:bg-[#084D59] text-white shadow-sm font-medium"
                >
                  Continue to Workspace
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
