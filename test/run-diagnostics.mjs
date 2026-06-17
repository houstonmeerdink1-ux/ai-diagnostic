// Full pipeline test — 10 real Kansas City businesses
// Run: node test/run-diagnostics.mjs

import fs from 'fs';

const API_KEY = process.env.VITE_ANTHROPIC_API_KEY || fs.readFileSync(
  new URL('../.env.local', import.meta.url).pathname, 'utf8'
).match(/VITE_ANTHROPIC_API_KEY=(.+)/)?.[1]?.trim();

const MODEL = 'claude-opus-4-8';

function stripFences(text) {
  return text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '').trim();
}

async function claude(system, user, maxTokens = 1500) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': API_KEY,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: maxTokens,
      system,
      messages: [{ role: 'user', content: user }],
    }),
  });
  const data = await res.json();
  const text = data.content?.find(b => b.type === 'text')?.text ?? '';
  return JSON.parse(stripFences(text));
}

const KC_BUSINESSES = [
  { businessName: 'Midwest Garage Doors KC', industry: 'Garage door installation & repair', description: 'Residential and commercial garage door installation, repair, and maintenance across the KC metro.' },
  { businessName: 'KC Lawn & Landscape', industry: 'Lawn care & landscaping', description: 'Weekly lawn maintenance, seasonal cleanups, and full landscaping services for residential KC homeowners.' },
  { businessName: 'Pinnacle Dental KC', industry: 'Dental practice', description: 'General and cosmetic dentistry for families in Overland Park, KS. Two dentists, one hygienist, front desk staff.' },
  { businessName: 'Summit HVAC Solutions', industry: 'HVAC installation & service', description: 'Heating, cooling, and air quality services for homes and small commercial buildings in greater Kansas City.' },
  { businessName: 'Johnson County Painting Co.', industry: 'Residential painting contractor', description: 'Interior and exterior painting for homes in Johnson County, KS. 4-person crew, mostly referral-based.' },
  { businessName: 'KC Auto Detail Pro', industry: 'Mobile auto detailing', description: 'Mobile detailing service that comes to the customer. Offering basic, full, and ceramic coating packages.' },
  { businessName: 'Olathe Chiropractic Center', industry: 'Chiropractic practice', description: 'Chiropractic adjustments, sports rehab, and wellness plans for patients in Olathe, KS.' },
  { businessName: 'Heartland Plumbing Services', industry: 'Plumbing contractor', description: 'Residential plumbing repairs, water heater installs, and drain cleaning across the KC metro.' },
  { businessName: 'KC Wedding Photography', industry: 'Wedding photography', description: 'Full-day wedding photography and videography coverage for couples in Kansas City and surrounding areas.' },
  { businessName: 'Shawnee Pest Control', industry: 'Pest control', description: 'Residential pest control, termite treatment, and quarterly prevention plans in Shawnee and western KC suburbs.' },
];

async function runBusiness(biz, index) {
  console.log(`\n[${index + 1}/10] ${biz.businessName}...`);

  // 1. Research
  const research = await claude(
    `You are an operations analyst. Return JSON only, no fences.
Shape: {"standard_process":["step1",...],"common_ai_tool_categories":["cat1",...],"common_pain_points":["pain1",...],"industry_notes":"..."}`,
    `Business: ${biz.businessName}\nIndustry: ${biz.industry}\nDescription: ${biz.description}`
  );
  console.log(`  ✓ Research`);

  // 2. Simulate 7 realistic owner answers based on industry
  const simulatedAnswers = await claude(
    `You are simulating a real small business owner answering discovery questions about their business. Be specific, realistic, and slightly frustrated — like a real owner would be. Return JSON only, no fences.
Shape: {"answers":["answer1","answer2","answer3","answer4","answer5","answer6","answer7"]}`,
    `Business: ${JSON.stringify(biz)}
Research context: ${JSON.stringify(research)}

Generate 7 realistic owner answers to these types of questions:
1. What the client experience looks like A to Z
2. What the back-end looks like behind the scenes
3. What's hurting right now
4. What their day looks like as an owner
5. What they wish they could hand off
6. What tools/software they use
7. Industry-specific pain point`
  );
  console.log(`  ✓ Simulated answers`);

  // 3. Score
  const scores = await claude(
    `You are an AI integration consultant. Score each business function and pick the top opportunity. Return JSON only, no fences.
Shape: {"functions":[{"function":"...","score":8.5,"rationale":"..."}],"chosen":"...","chosen_rationale":"..."}`,
    `Business: ${JSON.stringify(biz)}\nAnswers: ${JSON.stringify(simulatedAnswers.answers)}`
  );
  console.log(`  ✓ Scored → ${scores.chosen}`);

  // 4. Diagnosis
  const diagnosis = await claude(
    `You are an AI integration consultant writing an internal diagnostic. Be specific — name real tools. Return JSON only, no fences.
Shape: {"bottleneck":"...","current_workflow":["step1",...],"recommended_ai_categories":[{"category":"...","named_tools":["tool1"],"why":"...","estimated_time_saved":"..."}],"expected_impact":"...","engagement_pitch":"...","urgency":"high|medium|low"}`,
    `Business: ${JSON.stringify(biz)}\nResearch: ${JSON.stringify(research)}\nChosen area: ${scores.chosen}\nOwner answers: ${JSON.stringify(simulatedAnswers.answers)}`,
    2000
  );
  console.log(`  ✓ Diagnosis complete`);

  return {
    business: biz,
    research,
    scores,
    diagnosis,
    chosenFunction: scores.chosen,
  };
}

async function main() {
  console.log('=== KC Business AI Diagnostic Test ===');
  console.log(`Model: ${MODEL}\n`);

  const results = [];
  for (let i = 0; i < KC_BUSINESSES.length; i++) {
    try {
      const result = await runBusiness(KC_BUSINESSES[i], i);
      results.push({ status: 'ok', ...result });
    } catch (err) {
      console.log(`  ✗ Error: ${err.message}`);
      results.push({ status: 'error', business: KC_BUSINESSES[i], error: err.message });
    }
    // Small delay between businesses
    if (i < KC_BUSINESSES.length - 1) await new Promise(r => setTimeout(r, 1000));
  }

  // Save full JSON
  fs.writeFileSync('./test/results.json', JSON.stringify(results, null, 2));
  console.log('\n\n=== RESULTS SUMMARY ===\n');

  results.forEach((r, i) => {
    if (r.status === 'error') {
      console.log(`${i + 1}. ${r.business.businessName} — ERROR: ${r.error}`);
      return;
    }
    console.log(`${i + 1}. ${r.business.businessName}`);
    console.log(`   Top opportunity: ${r.chosenFunction}`);
    console.log(`   Bottleneck: ${r.diagnosis.bottleneck}`);
    console.log(`   Tools: ${r.diagnosis.recommended_ai_categories?.map(c => c.named_tools?.join(', ')).join(' | ')}`);
    console.log(`   Impact: ${r.diagnosis.expected_impact}`);
    console.log(`   Urgency: ${r.diagnosis.urgency?.toUpperCase()}`);
    console.log(`   Pitch: ${r.diagnosis.engagement_pitch}`);
    console.log('');
  });

  console.log('Full results saved to test/results.json');
}

main().catch(console.error);
