import { useState, useEffect } from 'react';
import Layout from './components/Layout';
import VoiceInput from './components/VoiceInput';
import { claudeJSON } from './api/claude';
import { loadSession, saveSession, clearSession, INITIAL_STATE } from './store/session';
import { notifyTeam } from './api/notify';
import './index.css';

const RESPONSE_HOURS = 24; // "we'll be in touch within X hours"

// ── Claude calls ──────────────────────────────────────────────────────────

async function scrapeWebsite(url) {
  try {
    const res = await fetch('/api/scrape', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

// COMBINED research + questions in a single call — major speed win
async function researchAndAskQuestions({ businessName, industry, description, siteData }) {
  const siteContext = siteData?.scraped
    ? `\n\nWEBSITE DATA (from their actual site):
Title: ${siteData.title}
Description: ${siteData.metaDesc}
Content: ${siteData.bodyText?.slice(0, 1500)}
Detected tools: ${siteData.toolSignals?.join(', ') || 'none'}`
    : '';

  return claudeJSON({
    system: `You are an operations analyst AND discovery interviewer. Do two things in one JSON response:

1. RESEARCH: Briefly analyze this industry's standard workflow, common pain points, AI tool categories, and what tools they appear to already use (from website if provided).

2. QUESTIONS: Generate 7 conversational discovery questions (plain language, no jargon, owner can answer in 30-90 seconds). Cover these angles naturally:
   - Client journey A-Z
   - Behind-the-scenes operations
   - What's hurting right now
   - What eats the owner's time
   - What they'd hand off if they could
   - Current tools/software
   - Industry-specific pain point

Respond with valid JSON only. No preamble, no code fences.
Shape: {"research":{"standard_process":["step1",...],"common_ai_tool_categories":["cat1",...],"common_pain_points":["pain1",...],"detected_tools":["tool1",...],"industry_notes":"...","site_observations":"..."},"questions":[{"question":"..."},...]}`,
    user: `Business: ${businessName}\nIndustry: ${industry}\nDescription: ${description}${siteContext}`,
    maxTokens: 2000,
  });
}

// COMBINED scoring + deep-dive question generation in one call
async function scoreAndPrepareDeepDive(intake, research, questions, answers) {
  const qa = questions.map((q, i) => ({ question: q.question, answer: answers[i] || '' }));
  return claudeJSON({
    system: `You are an AI integration consultant. Do two things in one JSON response:

1. SCORE: Analyze the owner's answers across these 7 functions: Lead Generation, Sales/Conversion, Fulfillment/Operations, Customer Communication, Back Office, People/HR, Knowledge/Decisions. Score each 0-10 based on: Volume (x2), Manual cost (x2), Standardization (x1.5), Tooling gap (x1.5), Proven solution exists (x1). Pick the single highest-leverage area as the deep-dive target.

2. DEEP-DIVE QUESTIONS: Generate 5 focused follow-up questions on the chosen area that map the workflow step by step — who does each step, how long, what tools, where it breaks, the cost of that friction. Plain language, conversational.

Respond with valid JSON only. No preamble, no code fences.
Shape: {"scores":{"functions":[{"function":"...","score":8.5,"rationale":"..."}],"chosen":"...","chosen_rationale":"..."},"deep_dive_questions":[{"question":"..."},...]}`,
    user: `Business: ${JSON.stringify(intake)}\nResearch: ${JSON.stringify(research)}\nQ&A: ${JSON.stringify(qa)}`,
    maxTokens: 2000,
  });
}

async function generateDiagnosis(intake, research, round1QA, scores, round2QA) {
  return claudeJSON({
    system: `You are an AI integration consultant writing an internal diagnostic report for your team. This is NOT shown to the client — it's your team's scoping document.

Be specific. Name real AI tools where confident. Describe the workflow as it actually runs today. Make the engagement pitch concrete.

Respond with valid JSON only. No preamble, no code fences.
Shape: {
  "bottleneck": "one sentence — the core constraint",
  "current_workflow": ["step1","step2",...],
  "recommended_ai_categories": [{"category":"...","named_tools":["tool1","tool2"],"why":"...","estimated_time_saved":"..."}],
  "expected_impact": "specific, quantified where possible",
  "engagement_pitch": "one line — what we would do and why",
  "urgency": "high|medium|low",
  "notes": "anything else relevant for scoping"
}`,
    user: `Business: ${JSON.stringify(intake)}\nResearch: ${JSON.stringify(research)}\nRound 1 Q&A: ${JSON.stringify(round1QA)}\nScoring: ${JSON.stringify(scores)}\nDeep dive Q&A: ${JSON.stringify(round2QA)}`,
    maxTokens: 2048,
    smart: true, // Opus for the final analysis only
  });
}

// ══════════════════════════════════════════════════════════════════════════

export default function App() {
  const [session, setSession] = useState(() => loadSession() || INITIAL_STATE);
  const [loading, setLoading] = useState(false);
  const [loadingMsg, setLoadingMsg] = useState('');
  const [error, setError] = useState(null);
  const [currentQ, setCurrentQ] = useState(0);

  useEffect(() => { saveSession(session); }, [session]);

  function update(patch) {
    setSession(s => ({ ...s, ...patch }));
  }

  // ── Intake ───────────────────────────────────────────────────────────────
  async function handleIntakeSubmit(e) {
    e.preventDefault();
    const fd = new FormData(e.target);
    const intake = {
      businessName: fd.get('businessName'),
      industry: fd.get('industry'),
      description: fd.get('description'),
      website: fd.get('website') || '',
    };
    update({ intake, phase: 'research' });
    setLoading(true);
    try {
      setLoadingMsg('Analyzing your business…');
      // Scrape (if URL) and research+questions kick off as soon as possible
      const sitePromise = intake.website ? scrapeWebsite(intake.website) : Promise.resolve(null);
      const siteData = await sitePromise;
      const result = await researchAndAskQuestions({ ...intake, siteData });
      update({ research: result.research, round1Questions: result.questions, phase: 'round1' });
      setCurrentQ(0);
    } catch (err) {
      setError(err.message);
      update({ phase: 'intake' });
    } finally {
      setLoading(false);
    }
  }

  // ── Round 1 ───────────────────────────────────────────────────────────────
  async function handleRound1Answer(answer) {
    const answers = [...session.round1Answers, answer];
    update({ round1Answers: answers });

    if (currentQ + 1 < session.round1Questions.length) {
      setCurrentQ(q => q + 1);
      return;
    }

    // Done — score and generate deep dive in ONE call
    setLoading(true);
    setLoadingMsg('Analyzing your answers…');
    update({ phase: 'scoring' });
    try {
      const result = await scoreAndPrepareDeepDive(session.intake, session.research, session.round1Questions, answers);
      update({
        scores: result.scores,
        chosenFunction: result.scores.chosen,
        round2Questions: result.deep_dive_questions,
        phase: 'scoring_reveal',
      });
    } catch (err) {
      setError(err.message);
      update({ phase: 'round1' });
    } finally {
      setLoading(false);
    }
  }

  // ── Round 2 ───────────────────────────────────────────────────────────────
  async function handleRound2Answer(answer) {
    const answers = [...session.round2Answers, answer];
    update({ round2Answers: answers });

    if (currentQ + 1 < session.round2Questions.length) {
      setCurrentQ(q => q + 1);
      return;
    }

    // Done — generate diagnosis internally, show client thank-you
    setLoading(true);
    setLoadingMsg('Building your diagnosis…');
    update({ phase: 'diagnosing' });
    try {
      const round1QA = session.round1Questions.map((q, i) => ({ question: q.question, answer: session.round1Answers[i] || '' }));
      const round2QA = session.round2Questions.map((q, i) => ({ question: q.question, answer: answers[i] || '' }));
      const diagnosis = await generateDiagnosis(session.intake, session.research, round1QA, session.scores, round2QA);
      update({ diagnosis, phase: 'complete' });
      // Fire-and-forget team notification — don't block UI on this
      notifyTeam({ intake: session.intake, diagnosis, scores: session.scores, research: session.research })
        .catch(err => console.warn('Notification failed:', err));
    } catch (err) {
      setError(err.message);
      update({ phase: 'round2' });
    } finally {
      setLoading(false);
    }
  }

  function startRound2() {
    setCurrentQ(0);
    update({ phase: 'round2' });
  }

  function restart() {
    clearSession();
    setSession(INITIAL_STATE);
    setCurrentQ(0);
    setError(null);
  }

  // ══ RENDER ════════════════════════════════════════════════════════════════
  if (loading) return <LoadingScreen message={loadingMsg} />;
  if (error) return <ErrorScreen message={error} onRetry={() => setError(null)} onRestart={restart} />;

  switch (session.phase) {
    case 'welcome':
      return <WelcomeScreen onContinue={() => update({ phase: 'intake' })} />;
    case 'intake':
      return <IntakeScreen onSubmit={handleIntakeSubmit} />;
    case 'round1':
      return (
        <QuestionScreen
          questions={session.round1Questions}
          currentQ={currentQ}
          onAnswer={handleRound1Answer}
          totalQuestions={session.round1Questions.length}
        />
      );
    case 'scoring_reveal':
      return <ScoringReveal scores={session.scores} onContinue={startRound2} />;
    case 'round2':
      return (
        <QuestionScreen
          questions={session.round2Questions}
          currentQ={currentQ}
          onAnswer={handleRound2Answer}
          totalQuestions={session.round2Questions.length}
          deepDive={session.chosenFunction}
        />
      );
    case 'complete':
      return <ThankYouScreen intake={session.intake} diagnosis={session.diagnosis} onRestart={restart} />;
    default:
      return <LoadingScreen message="Just a moment…" />;
  }
}

// ══ SCREENS ═══════════════════════════════════════════════════════════════

function WelcomeScreen({ onContinue }) {
  const [agreed, setAgreed] = useState(false);

  return (
    <Layout>
      {/* Header */}
      <div className="mb-6">
        <div className="inline-flex items-center px-3 py-1 rounded-full bg-violet-950 border border-violet-800 text-violet-400 text-xs font-medium mb-5">
          AI Opportunity Diagnostic — Form 1 of 2
        </div>
        <h1 className="text-2xl font-bold text-white leading-tight tracking-tight mb-2">
          Before we get started.
        </h1>
        <p className="text-zinc-400 text-sm leading-relaxed">
          This takes about 10 minutes. The more detail you share, the better we can diagnose exactly where AI saves you time and money.
        </p>
      </div>

      {/* How it works */}
      <div className="rounded-xl bg-zinc-900 border border-zinc-800 p-5 mb-4">
        <p className="text-xs font-mono text-zinc-500 uppercase tracking-widest mb-3">How this works</p>
        <div className="flex flex-col gap-4">
          <Step number="1" title="Form 1 — Discovery (you're here)">
            Answer a short set of questions about your business by voice or text. Our team reviews your answers and identifies the highest-leverage areas for AI.
          </Step>
          <Step number="2" title="We review & prepare">
            Our team analyzes your responses within <span className="text-white">24 hours</span>. We research the specific tools and integrations that fit your business.
          </Step>
          <Step number="3" title="Form 2 — Deep dive">
            We send you a second, focused set of questions that go deeper into the specific areas where AI can help most. This is where the real diagnosis happens.
          </Step>
        </div>
      </div>

      {/* Confidentiality */}
      <div className="rounded-xl bg-zinc-900 border border-zinc-800 p-5 mb-4">
        <div className="flex items-center gap-2 mb-3">
          <LockIcon />
          <p className="text-xs font-mono text-zinc-500 uppercase tracking-widest">Confidentiality & data use</p>
        </div>
        <div className="flex flex-col gap-3 text-sm text-zinc-400 leading-relaxed">
          <p>
            <span className="text-white font-medium">We operate under strict confidentiality.</span> Everything you share is treated as proprietary business information. We do not share, sell, or disclose your answers to any third party — ever.
          </p>
          <p>
            <span className="text-white font-medium">We are not a competitor.</span> Our only business is finding and integrating proven AI tools for companies like yours. Your information will never be used to compete with you or benefit anyone in your industry.
          </p>
          <p>
            <span className="text-white font-medium">Your data is deleted after review.</span> Once our team has identified your bottlenecks and documented recommendations, your raw responses are permanently deleted. We retain only our internal notes for the purpose of scoping your engagement.
          </p>
          <p>
            <span className="text-white font-medium">Non-Disclosure Agreement.</span> By proceeding, you acknowledge that this engagement is covered under mutual confidentiality terms. If your business requires a formal signed NDA before proceeding, contact us before completing this form.
          </p>
        </div>
      </div>

      {/* Tip */}
      <div className="rounded-xl bg-violet-950/40 border border-violet-900 p-4 mb-6">
        <p className="text-violet-300 text-sm leading-relaxed">
          <span className="font-semibold">Tip:</span> The more specific you are, the better. Tell us real numbers, real frustrations, real workflows. Vague answers produce vague recommendations. This is confidential — speak freely.
        </p>
      </div>

      {/* Agreement checkbox */}
      <label className="flex items-start gap-3 cursor-pointer mb-5">
        <div className="relative mt-0.5">
          <input
            type="checkbox"
            checked={agreed}
            onChange={e => setAgreed(e.target.checked)}
            className="sr-only"
          />
          <div className={`w-5 h-5 rounded border-2 flex items-center justify-center transition-colors ${agreed ? 'bg-violet-600 border-violet-600' : 'border-zinc-600 bg-zinc-900'}`}>
            {agreed && (
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                <path d="M2 6l3 3 5-5" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
          </div>
        </div>
        <span className="text-zinc-400 text-sm leading-relaxed">
          I understand this diagnostic is confidential, my data will not be shared or used against my business interests, and it will be deleted after review.
        </span>
      </label>

      <button
        onClick={onContinue}
        disabled={!agreed}
        className="w-full py-4 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-30 disabled:cursor-not-allowed text-white font-semibold text-base transition-colors"
      >
        I understand — let's go →
      </button>
    </Layout>
  );
}

function Step({ number, title, children }) {
  return (
    <div className="flex gap-3">
      <div className="w-6 h-6 rounded-full bg-violet-900 border border-violet-700 text-violet-400 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
        {number}
      </div>
      <div>
        <p className="text-white text-sm font-medium mb-0.5">{title}</p>
        <p className="text-zinc-400 text-xs leading-relaxed">{children}</p>
      </div>
    </div>
  );
}

function LockIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-zinc-500">
      <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </svg>
  );
}

function IntakeScreen({ onSubmit }) {
  return (
    <Layout>
      <div className="mb-8">
        <div className="inline-flex items-center px-3 py-1 rounded-full bg-violet-950 border border-violet-800 text-violet-400 text-xs font-medium mb-5">
          AI Opportunity Diagnostic
        </div>
        <h1 className="text-2xl font-bold text-white leading-tight tracking-tight mb-2">
          Find where AI pays off in your business.
        </h1>
        <p className="text-zinc-400 text-sm leading-relaxed">
          Answer a few questions by voice. We'll identify where AI can save you the most time and money, and follow up with a plan.
        </p>
      </div>

      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <Field label="Business name" name="businessName" placeholder="e.g. MCO Roofing" required />
        <Field label="Industry" name="industry" placeholder="e.g. Residential roofing contractor" required />
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium text-zinc-400 uppercase tracking-wider">What you do</label>
          <textarea
            name="description"
            required
            rows={3}
            placeholder="1–2 sentences on what your business does and who you serve"
            className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-4 py-3 text-zinc-100 text-sm placeholder-zinc-600 resize-none focus:outline-none focus:border-violet-500 transition-colors"
          />
        </div>

        {/* Website URL — optional but recommended */}
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium text-zinc-400 uppercase tracking-wider flex items-center gap-2">
            Website
            <span className="text-zinc-600 normal-case font-normal">optional but recommended</span>
          </label>
          <input
            name="website"
            type="url"
            placeholder="https://yourbusiness.com"
            className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-4 py-3 text-zinc-100 text-sm placeholder-zinc-600 focus:outline-none focus:border-violet-500 transition-colors"
          />
          <p className="text-zinc-600 text-xs leading-relaxed">
            We'll read your site to learn your actual services and tech stack — makes the questions significantly more relevant.
          </p>
        </div>

        <button
          type="submit"
          className="w-full py-4 rounded-xl bg-violet-600 hover:bg-violet-500 text-white font-semibold text-base transition-colors mt-2"
        >
          Start →
        </button>
      </form>
    </Layout>
  );
}

function Field({ label, name, placeholder, required }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-xs font-medium text-zinc-400 uppercase tracking-wider">{label}</label>
      <input
        name={name}
        required={required}
        placeholder={placeholder}
        className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-4 py-3 text-zinc-100 text-sm placeholder-zinc-600 focus:outline-none focus:border-violet-500 transition-colors"
      />
    </div>
  );
}

function QuestionScreen({ questions, currentQ, onAnswer, totalQuestions, deepDive }) {
  if (!questions?.length) return <LoadingScreen message="Preparing questions…" />;
  const q = questions[currentQ];

  return (
    <Layout>
      <div className="mb-6">
        {deepDive && (
          <div className="inline-flex items-center px-3 py-1 rounded-full bg-amber-950 border border-amber-800 text-amber-400 text-xs font-medium mb-4">
            Digging into: {deepDive}
          </div>
        )}
        <div className="flex items-center justify-between mb-5">
          <span className="text-xs text-zinc-500 font-mono">
            Question {currentQ + 1} of {totalQuestions}
          </span>
          <ProgressBar current={currentQ + 1} total={totalQuestions} />
        </div>
        <h2 className="text-xl font-semibold text-white leading-snug">{q.question}</h2>
      </div>
      <VoiceInput
        key={`q-${currentQ}`}
        onComplete={onAnswer}
        placeholder="Speak or type your answer…"
      />
    </Layout>
  );
}

function ScoringReveal({ scores, onContinue }) {
  if (!scores) return <LoadingScreen message="Analyzing…" />;
  return (
    <Layout>
      <div className="flex-1 flex flex-col justify-center">
        <div className="inline-flex items-center px-3 py-1 rounded-full bg-emerald-950 border border-emerald-800 text-emerald-400 text-xs font-medium mb-5">
          Almost done
        </div>
        <h2 className="text-xl font-bold text-white mb-3">Just a few more questions.</h2>
        <p className="text-zinc-400 text-sm leading-relaxed mb-6">
          Based on what you've shared, we want to dig a bit deeper into one area before we wrap up.
        </p>
        <div className="rounded-xl border border-violet-700 bg-violet-950/40 p-5 mb-6">
          <p className="text-violet-400 text-xs font-mono uppercase tracking-widest mb-1">Focusing on</p>
          <p className="text-white text-xl font-bold">{scores.chosen}</p>
          <p className="text-zinc-400 text-sm mt-2">{scores.chosen_rationale}</p>
        </div>
        <button
          onClick={onContinue}
          className="w-full py-4 rounded-xl bg-violet-600 hover:bg-violet-500 text-white font-semibold text-base transition-colors"
        >
          Continue →
        </button>
      </div>
    </Layout>
  );
}

// Client sees this — simple, warm, no diagnosis revealed
function ThankYouScreen({ intake, diagnosis, onRestart }) {
  const [showInternal, setShowInternal] = useState(false);

  return (
    <Layout>
      {!showInternal ? (
        // ── CLIENT VIEW ──────────────────────────────────────────────────
        <div className="flex-1 flex flex-col items-center justify-center text-center gap-5">
          <div className="w-16 h-16 rounded-full bg-emerald-900 border border-emerald-700 flex items-center justify-center text-3xl">
            ✓
          </div>
          <div>
            <h2 className="text-2xl font-bold text-white mb-2">You're all set, {intake?.businessName}.</h2>
            <p className="text-zinc-400 text-sm leading-relaxed max-w-xs mx-auto">
              Our team is reviewing your answers now. We'll reach out within{' '}
              <span className="text-white font-medium">{RESPONSE_HOURS} hours</span> with
              a clear picture of where AI fits in your business and exactly what we'd do.
            </p>
          </div>
          <p className="text-zinc-600 text-xs">
            Questions? Reach out anytime.
          </p>

          {/* Hidden internal access — small tap target at bottom */}
          <button
            onClick={() => setShowInternal(true)}
            className="mt-8 text-zinc-800 text-xs hover:text-zinc-600 transition-colors"
          >
            · · ·
          </button>
        </div>
      ) : (
        // ── INTERNAL DIAGNOSIS VIEW ──────────────────────────────────────
        <div>
          <div className="flex items-center justify-between mb-5">
            <div className="inline-flex items-center px-3 py-1 rounded-full bg-amber-950 border border-amber-800 text-amber-400 text-xs font-medium">
              Internal — do not share
            </div>
            <button onClick={() => setShowInternal(false)} className="text-zinc-500 text-xs hover:text-zinc-300">
              ← Back
            </button>
          </div>

          <h2 className="text-lg font-bold text-white mb-1">{intake?.businessName}</h2>
          <p className="text-zinc-500 text-xs mb-5">{intake?.industry}</p>

          {diagnosis ? (
            <>
              <Section title="The Bottleneck">
                <p className="text-zinc-300 text-sm leading-relaxed">{diagnosis.bottleneck}</p>
              </Section>

              <Section title="How it runs today">
                <ol className="flex flex-col gap-2">
                  {diagnosis.current_workflow?.map((step, i) => (
                    <li key={i} className="flex gap-3 text-sm text-zinc-300">
                      <span className="text-violet-500 font-mono shrink-0">{i + 1}.</span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ol>
              </Section>

              <Section title="Where AI plugs in">
                {diagnosis.recommended_ai_categories?.map((rec, i) => (
                  <div key={i} className="mb-3 p-4 rounded-lg bg-zinc-900 border border-zinc-800">
                    <div className="flex items-start justify-between gap-2 mb-1">
                      <p className="text-white font-semibold text-sm">{rec.category}</p>
                      {rec.estimated_time_saved && (
                        <span className="text-emerald-400 text-xs shrink-0">{rec.estimated_time_saved}</span>
                      )}
                    </div>
                    {rec.named_tools?.length > 0 && (
                      <div className="flex flex-wrap gap-1 mb-2">
                        {rec.named_tools.map(t => (
                          <span key={t} className="px-2 py-0.5 rounded-full bg-violet-900 text-violet-300 text-xs">{t}</span>
                        ))}
                      </div>
                    )}
                    <p className="text-zinc-400 text-xs leading-relaxed">{rec.why}</p>
                  </div>
                ))}
              </Section>

              <Section title="Expected impact">
                <p className="text-zinc-300 text-sm leading-relaxed">{diagnosis.expected_impact}</p>
              </Section>

              <Section title="Engagement pitch">
                <p className="text-zinc-300 text-sm leading-relaxed">{diagnosis.engagement_pitch}</p>
              </Section>

              {diagnosis.urgency && (
                <Section title="Urgency">
                  <span className={`inline-flex px-3 py-1 rounded-full text-xs font-medium ${
                    diagnosis.urgency === 'high' ? 'bg-red-950 text-red-400 border border-red-800' :
                    diagnosis.urgency === 'medium' ? 'bg-amber-950 text-amber-400 border border-amber-800' :
                    'bg-zinc-800 text-zinc-400'
                  }`}>
                    {diagnosis.urgency}
                  </span>
                </Section>
              )}

              {diagnosis.notes && (
                <Section title="Notes">
                  <p className="text-zinc-400 text-sm leading-relaxed">{diagnosis.notes}</p>
                </Section>
              )}

              <div className="flex gap-3 mt-6 mb-4">
                <button
                  onClick={() => navigator.clipboard.writeText(buildReportText(diagnosis, intake))}
                  className="flex-1 py-3 rounded-xl border border-zinc-700 text-zinc-300 text-sm font-medium hover:bg-zinc-800 transition-colors"
                >
                  Copy report
                </button>
                <button
                  onClick={() => downloadReport(diagnosis, intake)}
                  className="flex-1 py-3 rounded-xl border border-zinc-700 text-zinc-300 text-sm font-medium hover:bg-zinc-800 transition-colors"
                >
                  Download
                </button>
              </div>
            </>
          ) : (
            <p className="text-zinc-500 text-sm">Diagnosis not available.</p>
          )}

          <button
            onClick={onRestart}
            className="w-full py-3 rounded-xl bg-zinc-800 text-zinc-400 text-sm hover:bg-zinc-700 transition-colors mt-2"
          >
            Start new interview
          </button>
        </div>
      )}
    </Layout>
  );
}

function Section({ title, children }) {
  return (
    <div className="mt-5">
      <p className="text-xs font-mono text-zinc-500 uppercase tracking-widest mb-2">{title}</p>
      {children}
    </div>
  );
}

function ProgressBar({ current, total }) {
  return (
    <div className="flex gap-1">
      {Array.from({ length: total }).map((_, i) => (
        <div
          key={i}
          className={`h-1 rounded-full transition-all duration-300 ${
            i < current ? 'bg-violet-500 w-5' : 'bg-zinc-700 w-3'
          }`}
        />
      ))}
    </div>
  );
}

function LoadingScreen({ message }) {
  return (
    <Layout>
      <div className="flex-1 flex flex-col items-center justify-center gap-4">
        <div className="w-10 h-10 rounded-full border-2 border-violet-500 border-t-transparent animate-spin" />
        <p className="text-zinc-400 text-sm text-center max-w-[200px]">{message}</p>
      </div>
    </Layout>
  );
}

function ErrorScreen({ message, onRetry, onRestart }) {
  return (
    <Layout>
      <div className="flex-1 flex flex-col items-center justify-center gap-4">
        <div className="rounded-xl bg-red-950 border border-red-800 p-5 w-full">
          <p className="text-red-400 font-mono text-sm mb-1">Something went wrong</p>
          <p className="text-red-300 text-xs break-all leading-relaxed">{message}</p>
        </div>
        <button onClick={onRetry} className="w-full py-3 rounded-xl bg-violet-600 text-white font-semibold text-sm">
          Retry
        </button>
        <button onClick={onRestart} className="w-full py-3 rounded-xl border border-zinc-700 text-zinc-400 text-sm">
          Start over
        </button>
      </div>
    </Layout>
  );
}

function buildReportText(diagnosis, intake) {
  return `AI OPPORTUNITY DIAGNOSTIC — INTERNAL REPORT
${intake?.businessName?.toUpperCase()} | ${intake?.industry}
${'='.repeat(55)}

THE BOTTLENECK
${diagnosis.bottleneck}

HOW IT RUNS TODAY
${diagnosis.current_workflow?.map((s, i) => `${i + 1}. ${s}`).join('\n')}

WHERE AI PLUGS IN
${diagnosis.recommended_ai_categories?.map(r =>
  `• ${r.category}\n  Tools: ${r.named_tools?.join(', ') || 'TBD'}\n  Time saved: ${r.estimated_time_saved || 'TBD'}\n  ${r.why}`
).join('\n\n')}

EXPECTED IMPACT
${diagnosis.expected_impact}

ENGAGEMENT PITCH
${diagnosis.engagement_pitch}

URGENCY: ${diagnosis.urgency?.toUpperCase() || 'TBD'}

NOTES
${diagnosis.notes || '—'}
`;
}

function downloadReport(diagnosis, intake) {
  const text = buildReportText(diagnosis, intake);
  const blob = new Blob([text], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${(intake?.businessName || 'diagnosis').replace(/\s+/g, '-')}-AI-report.txt`;
  a.click();
}
