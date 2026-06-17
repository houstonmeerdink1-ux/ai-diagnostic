// Send completed diagnosis to the team via Resend email
// Requires VITE_RESEND_API_KEY in .env.local
// Team email set in VITE_TEAM_EMAIL

const RESEND_KEY = import.meta.env.VITE_RESEND_API_KEY;
const TEAM_EMAIL = import.meta.env.VITE_TEAM_EMAIL || 'houston@mcoroofing.com';
const FROM_EMAIL = import.meta.env.VITE_FROM_EMAIL || 'diagnostic@yourdomain.com';

export async function notifyTeam({ intake, diagnosis, scores, research }) {
  if (!RESEND_KEY) {
    console.warn('VITE_RESEND_API_KEY not set — skipping email notification');
    return { skipped: true };
  }

  const urgencyColor = {
    high: '#ef4444',
    medium: '#f59e0b',
    low: '#6b7280',
  }[diagnosis.urgency] || '#6b7280';

  const toolsList = diagnosis.recommended_ai_categories
    ?.map(r => `<li><strong>${r.category}</strong> — ${r.named_tools?.join(', ') || 'TBD'}<br><small style="color:#9ca3af">${r.why}</small>${r.estimated_time_saved ? `<br><small style="color:#34d399">⏱ ${r.estimated_time_saved}</small>` : ''}</li>`)
    .join('') || '';

  const workflowList = diagnosis.current_workflow
    ?.map((s, i) => `<li>${i + 1}. ${s}</li>`)
    .join('') || '';

  const html = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:#0f0f0f;color:#e4e4e7;max-width:640px;margin:0 auto;padding:24px">

  <div style="margin-bottom:24px">
    <span style="background:#1e1b4b;border:1px solid #312e81;color:#a5b4fc;font-size:11px;font-weight:600;padding:4px 10px;border-radius:20px;letter-spacing:0.05em;text-transform:uppercase">
      New AI Diagnostic — Internal Report
    </span>
  </div>

  <h1 style="font-size:22px;font-weight:700;color:#fff;margin:0 0 4px">${intake.businessName}</h1>
  <p style="color:#71717a;font-size:14px;margin:0 0 24px">${intake.industry}</p>

  <div style="background:#18181b;border:1px solid #27272a;border-radius:12px;padding:16px;margin-bottom:16px">
    <p style="color:#71717a;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.08em;margin:0 0 8px">Urgency</p>
    <span style="background:${urgencyColor}22;border:1px solid ${urgencyColor}55;color:${urgencyColor};font-size:12px;font-weight:700;padding:4px 12px;border-radius:20px;text-transform:uppercase">${diagnosis.urgency}</span>
  </div>

  <div style="background:#18181b;border:1px solid #27272a;border-radius:12px;padding:16px;margin-bottom:16px">
    <p style="color:#71717a;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.08em;margin:0 0 8px">The Bottleneck</p>
    <p style="color:#e4e4e7;font-size:15px;margin:0;line-height:1.6">${diagnosis.bottleneck}</p>
  </div>

  <div style="background:#18181b;border:1px solid #27272a;border-radius:12px;padding:16px;margin-bottom:16px">
    <p style="color:#71717a;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.08em;margin:0 0 8px">How It Runs Today</p>
    <ul style="color:#a1a1aa;font-size:13px;margin:0;padding-left:16px;line-height:1.8">${workflowList}</ul>
  </div>

  <div style="background:#18181b;border:1px solid #27272a;border-radius:12px;padding:16px;margin-bottom:16px">
    <p style="color:#71717a;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.08em;margin:0 0 8px">Where AI Plugs In</p>
    <ul style="color:#a1a1aa;font-size:13px;margin:0;padding-left:16px;line-height:2">${toolsList}</ul>
  </div>

  <div style="background:#18181b;border:1px solid #27272a;border-radius:12px;padding:16px;margin-bottom:16px">
    <p style="color:#71717a;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.08em;margin:0 0 8px">Expected Impact</p>
    <p style="color:#e4e4e7;font-size:14px;margin:0;line-height:1.6">${diagnosis.expected_impact}</p>
  </div>

  <div style="background:#1e1b4b;border:1px solid #312e81;border-radius:12px;padding:16px;margin-bottom:24px">
    <p style="color:#7c3aed;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.08em;margin:0 0 8px">Engagement Pitch</p>
    <p style="color:#c4b5fd;font-size:15px;font-weight:500;margin:0;line-height:1.6">${diagnosis.engagement_pitch}</p>
  </div>

  ${diagnosis.notes ? `<div style="background:#18181b;border:1px solid #27272a;border-radius:12px;padding:16px;margin-bottom:16px">
    <p style="color:#71717a;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.08em;margin:0 0 8px">Notes</p>
    <p style="color:#a1a1aa;font-size:13px;margin:0;line-height:1.6">${diagnosis.notes}</p>
  </div>` : ''}

  <p style="color:#3f3f46;font-size:11px;text-align:center;margin-top:24px">
    AI Opportunity Diagnostic · Internal use only · Data deleted after review
  </p>
</body>
</html>`;

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${RESEND_KEY}`,
    },
    body: JSON.stringify({
      from: FROM_EMAIL,
      to: TEAM_EMAIL,
      subject: `🔍 New Diagnostic: ${intake.businessName} — ${diagnosis.urgency?.toUpperCase()} urgency`,
      html,
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Email failed: ${err}`);
  }

  return await res.json();
}
