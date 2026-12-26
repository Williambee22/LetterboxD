'use strict';

// Numbers are changes to a caption total (Content + Achievement), not overall
// score. Group aliases affect each caption within that group. Choices and all
// dice outcomes are evaluated by the server.
const pick = (label, description, dc, success, failure) =>
  ({ label, description, dc, success, failure });
const scene = (id, category, title, description, choices) =>
  ({ id, category, title, description, choices });
const P = pick;
const SCENARIOS = [
  scene('storm', 'Tour', 'The field is underwater', 'An overnight storm wipes out your outdoor rehearsal block. The next contest is tomorrow.', [
    P('Indoor fundamentals', 'Work on timing and individual technique under cover.', 4, { MUSIC: .24 }, { VIS: -.08 }),
    P('Find a replacement field', 'Send staff scrambling for another venue.', 9, { VIS: .52 }, { VIS: -.32 }),
    P('Rebuild the closer indoors', 'Use the disruption to try a new staging idea.', 14, { GE: .85, VIS: .20 }, { GE: -.42, VIS: -.20 })]),
  scene('bus', 'Tour', 'Bus breakdown', 'A bus will not start at the housing site, and the rehearsal clock is ticking.', [
    P('Split the rehearsal', 'Run sectionals until transportation catches up.', 4, { MUSIC: .20 }, { VIS: -.10 }),
    P('Rent emergency transport', 'Keep the full ensemble together.', 9, { ALL: .22 }, { ALL: -.12 }),
    P('Move rehearsal to the parking lot', 'Turn the lost day into a focused visual block.', 13, { VIS: .78 }, { VIS: -.48 })]),
  scene('show-rewrite', 'Design', 'The closer is not landing', 'The design team wants to make a change to the ending before the next regional.', [
    P('Clean the existing ending', 'Choose consistency and avoid learning new drill.', 4, { 'Visual Performance': .36, 'Brass Performance': .16 }, { GE: -.10 }),
    P('Change the final phrase', 'Rework the last musical impact and a few sets.', 9, { GE: .52, 'Music Analysis': .30 }, { VIS: -.28 }),
    P('Rip up the ending', 'Go all in on a new emotional payoff.', 14, { GE: 1.20, 'Music Analysis': .60 }, { GE: -.70, VIS: -.30 })]),
  scene('brass-tuning', 'Music', 'Brass intonation crisis', 'A recording reveals tuning problems in the middle of the show.', [
    P('Slow tuning block', 'Isolate sustained chords and rebuild confidence.', 3, { 'Brass Performance': .42 }, { 'Brass Performance': -.10 }),
    P('Revoice the difficult passage', 'Give the line a cleaner harmonic texture.', 8, { 'Brass Performance': .67, 'Music Analysis': .32 }, { 'Music Analysis': -.25 }),
    P('Keep the difficult voicing', 'Try to master it at full performance tempo.', 13, { 'Brass Performance': 1.08, GE: .18 }, { 'Brass Performance': -.62 })]),
  scene('guard-silk', 'Visual', 'The new silks arrive', 'The guard has just received new equipment that could improve the visual impact.', [
    P('Keep the choreography', 'Introduce the silks gradually.', 4, { 'Color Guard': .35 }, { 'Color Guard': -.10 }),
    P('Add a feature toss', 'Use the new color in one key effect moment.', 9, { 'Color Guard': .67, GE: .28 }, { 'Color Guard': -.40 }),
    P('Redesign the whole feature', 'Go for the memorable toss sequence.', 14, { 'Color Guard': 1.18, GE: .50 }, { 'Color Guard': -.70, 'Visual Performance': -.20 })]),
  scene('perc-lick', 'Music', 'Battery feature debate', 'The percussion staff proposes a harder version of the battery break.', [
    P('Clean the current book', 'Prioritize consistency and timing.', 4, { PERC: .34 }, { PERC: -.08 }),
    P('Add one layered phrase', 'Increase demand without replacing everything.', 9, { PERC: .62, 'Music Analysis': .28 }, { PERC: -.36 }),
    P('Install the full feature', 'Risk an ambitious book for a caption breakthrough.', 14, { PERC: 1.14, 'Music Analysis': .40 }, { PERC: -.72 })]),
  scene('props', 'Design', 'Prop malfunction', 'A major prop is unreliable during rehearsals.', [
    P('Simplify the prop', 'Keep the concept and remove moving parts.', 4, { 'Visual Performance': .30 }, { GE: -.12 }),
    P('Repair it on tour', 'Keep the original staging if the repair holds.', 9, { GE: .50, 'Visual Analysis': .34 }, { 'Visual Performance': -.35 }),
    P('Stage without it', 'Rework the visual idea around performers.', 13, { VIS: .58, GE: .45 }, { VIS: -.40 })]),
  scene('guest-clinic', 'Staff', 'A guest clinician visits', 'An experienced instructor offers one afternoon with your corps.', [
    P('Brass clinic', 'Work on clarity, balance and articulation.', 4, { 'Brass Performance': .50 }, { 'Brass Performance': -.06 }),
    P('Visual clinic', 'Build a new approach to body and drill technique.', 8, { VIS: .43 }, { VIS: -.20 }),
    P('Full ensemble concept clinic', 'Ask for a substantial new interpretive approach.', 12, { GE: .78, 'Music Analysis': .30 }, { GE: -.32 })]),
  scene('heat', 'Members', 'A brutal heat wave', 'High temperatures make sustaining a long rehearsal day difficult. Keep members safe.', [
    P('Shorter shaded blocks', 'Protect recovery and work in focused chunks.', 3, { 'Visual Performance': .24, 'Brass Performance': .20 }, {}),
    P('Move to the cooler indoor site', 'Trade field time for detailed music and technique.', 7, { MUSIC: .40 }, { VIS: -.15 }),
    P('Reschedule to evening', 'Arrange transport and lights; rehearse only when conditions are safe.', 12, { ALL: .38 }, { ALL: -.20 })]),
  scene('critique', 'Staff', 'A tough judge critique', 'The critique panel sees something completely different from what your designers intended.', [
    P('Clarify existing staging', 'Make the message easier to read.', 4, { 'GE 1': .50 }, { 'GE 1': -.10 }),
    P('Rework the transitions', 'Connect the ideas in a more effective way.', 9, { GE: .58 }, { 'Visual Analysis': -.25 }),
    P('Ignore the critique and double down', 'Commit completely to the original concept.', 14, { GE: 1.00, 'Music Analysis': .32 }, { GE: -.68 })]),
  scene('practice-space', 'Tour', 'Unexpected stadium access', 'A local school offers its football stadium for an extra rehearsal block.', [
    P('Full runs', 'Build consistency under performance conditions.', 4, { ALL: .18 }, { ALL: -.05 }),
    P('Focus on staging', 'Use the stands and field markings to refine pictures.', 8, { VIS: .50 }, { VIS: -.20 }),
    P('Test a new opening', 'Invite observers to assess a risky design change.', 13, { GE: .95, VIS: .20 }, { GE: -.48 })]),
  scene('battery-sound', 'Music', 'A new tuning experiment', 'The battery staff is considering a different tuning approach.', [
    P('Make a small adjustment', 'Keep the established sound and refine it.', 3, { PERC: .35 }, { PERC: -.08 }),
    P('Test the new tuning in ensemble', 'Balance clarity against blended sound.', 8, { PERC: .63 }, { PERC: -.36 }),
    P('Rebuild the sound from scratch', 'Commit to a distinctive new percussion voice.', 13, { PERC: 1.10, 'Music Analysis': .24 }, { PERC: -.68 })]),
  scene('front-ensemble', 'Music', 'Front ensemble timing problem', 'The pit and field ensemble are struggling to stay together over distance.', [
    P('Metronome and timing grids', 'Isolate the timing relationships.', 4, { 'Music Analysis': .42 }, { 'Music Analysis': -.08 }),
    P('Adjust ensemble responsibilities', 'Reassign cues and simplify communication.', 8, { 'Music Analysis': .64, PERC: .24 }, { PERC: -.28 }),
    P('Reorchestrate the transition', 'Trade familiarity for a clearer musical handoff.', 13, { 'Music Analysis': 1.00, PERC: .40 }, { 'Music Analysis': -.58 })]),
  scene('new-drill', 'Visual', 'A drill designer sends new sets', 'A sequence near the middle of the production has an alternate visual design.', [
    P('Keep the existing drill', 'Spend the block improving precision.', 4, { 'Visual Performance': .42 }, { 'Visual Performance': -.08 }),
    P('Install a few new sets', 'Increase demand in the strongest part of the sequence.', 9, { 'Visual Analysis': .70, GE: .20 }, { 'Visual Performance': -.35 }),
    P('Install all the new drill', 'Trust the visual team and chase a major score jump.', 14, { VIS: .90, GE: .28 }, { VIS: -.56 })]),
  scene('flu', 'Members', 'Several performers are unwell', 'A minor illness is circulating through the corps; affected members need time to recover.', [
    P('Rest and modified assignments', 'Let affected members recover while healthy members work in sections.', 3, { ALL: .12 }, {}),
    P('Adjust the staging temporarily', 'Mark holes clearly and prioritize unaffected phrases.', 7, { 'Visual Performance': .36 }, { 'Visual Analysis': -.14 }),
    P('Rehearse through a revised safe plan', 'Use limited full ensemble time only when members are well enough.', 11, { MUSIC: .50, VIS: .24 }, { ALL: -.20 })]),
  scene('soloist', 'Music', 'A soloist finds a new idea', 'A featured performer has developed a different interpretation of a key moment.', [
    P('Preserve the current phrase', 'Fine-tune the soloist’s confidence.', 4, { 'Brass Performance': .42 }, { 'Brass Performance': -.08 }),
    P('Adjust the phrasing', 'Create a more expressive musical line.', 8, { 'Music Analysis': .62, 'GE 2': .30 }, { 'Music Analysis': -.20 }),
    P('Reimagine the feature', 'Restage the effect around the new interpretation.', 13, { GE: .90, 'Brass Performance': .48 }, { GE: -.50 })]),
  scene('uniforms', 'Visual', 'Uniform change opportunity', 'A costume detail finally becomes available midway through tour.', [
    P('Use it for the finale', 'Start with a simple visual accent.', 4, { 'GE 1': .32 }, { 'Color Guard': -.08 }),
    P('Build a reveal moment', 'Feature the change during a musical impact.', 8, { GE: .50, 'Color Guard': .32 }, { 'Visual Performance': -.26 }),
    P('Choreograph an integrated change', 'Risk a more demanding costume sequence.', 13, { GE: .82, 'Color Guard': .85 }, { 'Color Guard': -.54, 'Visual Performance': -.30 })]),
  scene('crowd', 'Design', 'The crowd loves an unexpected moment', 'A small section of the audience reaction is stronger than the designers predicted.', [
    P('Polish the moment', 'Lean into the crowd reaction without changing the show.', 4, { 'GE 1': .40 }, { 'GE 1': -.08 }),
    P('Expand the idea', 'Develop the effect across another phrase.', 9, { GE: .56, 'Music Analysis': .22 }, { GE: -.32 }),
    P('Make it the central theme', 'Rework the production to build toward that reaction.', 14, { GE: 1.10 }, { GE: -.66 })]),
  scene('staff-disagreement', 'Staff', 'Design staff disagreement', 'Two caption heads disagree about how to approach the next change.', [
    P('Keep the rehearsal plan', 'Use the scheduled block for fundamentals.', 4, { ALL: .18 }, { ALL: -.05 }),
    P('Run a collaborative workshop', 'Combine the contrasting perspectives.', 8, { GE: .40, 'Visual Analysis': .36, 'Music Analysis': .36 }, { ALL: -.14 }),
    P('Choose one bold vision', 'Commit to the more ambitious design direction.', 13, { GE: .80, 'Visual Analysis': .40 }, { GE: -.44 })]),
  scene('wind', 'Visual', 'Windy equipment rehearsal', 'Strong wind is making equipment work inconsistent.', [
    P('Adapt the toss heights', 'Refine reliable choreography for current conditions.', 3, { 'Color Guard': .38 }, { 'Color Guard': -.06 }),
    P('Practice the difficult release technique safely', 'Build a still more resilient feature in controlled conditions.', 8, { 'Color Guard': .66 }, { 'Color Guard': -.28 }),
    P('Replace the feature with body choreography', 'Try a visually ambitious alternate statement.', 13, { 'Color Guard': .86, 'Visual Analysis': .50 }, { VIS: -.40 })]),
  scene('brass-visual', 'Music', 'Marching while playing', 'Brass quality drops whenever the drill becomes demanding.', [
    P('Break down the movement', 'Practice the musical line in small chunks.', 4, { 'Brass Performance': .44, 'Visual Performance': .16 }, { 'Brass Performance': -.08 }),
    P('Modify the drill and breathing plan', 'Balance visual demand and musical stability.', 8, { 'Brass Performance': .70, 'Visual Performance': .30 }, { 'Visual Analysis': -.30 }),
    P('Keep the demand and rebuild technique', 'Chase a breakthrough in both captions.', 13, { 'Brass Performance': 1.00, 'Visual Performance': .70 }, { 'Brass Performance': -.64, 'Visual Performance': -.25 })]),
  scene('housing', 'Tour', 'Housing site mix-up', 'Your assigned school is unavailable. The tour manager finds alternatives.', [
    P('Settle into nearby housing', 'Keep members rested and work shorter sectionals.', 4, { ALL: .16 }, { ALL: -.06 }),
    P('Find an alternate rehearsal facility', 'Recover some of the lost ensemble time.', 8, { VIS: .42, MUSIC: .20 }, { VIS: -.25 }),
    P('Coordinate a joint rehearsal', 'Arrange a useful shared block with another corps.', 13, { ALL: .42 }, { ALL: -.24 })]),
  scene('electronics', 'Music', 'Electronics rehearsal', 'The balance between acoustic and electronic sound is inconsistent.', [
    P('Simplify the mix', 'Create more space for the live sound.', 4, { 'Music Analysis': .40 }, { 'Music Analysis': -.10 }),
    P('Rebalance the featured moments', 'Focus the electronics on the biggest musical effects.', 8, { 'Music Analysis': .58, 'GE 2': .40 }, { 'GE 2': -.24 }),
    P('Redesign the soundscape', 'Try a much more integrated sonic concept.', 13, { 'Music Analysis': 1.00, GE: .46 }, { 'Music Analysis': -.60, GE: -.22 })]),
  scene('video', 'Staff', 'A training video reveals the truth', 'Footage from the stands exposes a pattern of timing and spacing errors.', [
    P('Assign targeted review', 'Give every performer a clear improvement task.', 4, { 'Visual Performance': .38 }, { 'Visual Performance': -.08 }),
    P('Rebuild a problem transition', 'Change responsibilities between sections.', 8, { VIS: .42, 'Music Analysis': .20 }, { VIS: -.20 }),
    P('Run an intensive technique redesign', 'Attempt a complete correction of the root problem.', 13, { VIS: .84 }, { VIS: -.52 })]),
  scene('regional', 'Tour', 'A surprise early regional', 'The next contest has a notably demanding judging panel.', [
    P('Trust the current process', 'Keep the run consistent and focus on execution.', 4, { ALL: .19 }, { ALL: -.06 }),
    P('Target the panel’s likely priorities', 'Spend extra time on musical and visual detail.', 9, { 'Music Analysis': .54, 'Visual Analysis': .54 }, { GE: -.20 }),
    P('Reveal a major change', 'Take a chance on the strongest untested effect.', 14, { GE: 1.04, 'Visual Analysis': .30 }, { GE: -.60 })]),
  scene('alumni', 'Staff', 'Alumni day', 'Several experienced alumni show up to offer feedback and encouragement.', [
    P('Section mentorship', 'Let alumni share practical technique tips.', 4, { MUSIC: .26 }, { MUSIC: -.06 }),
    P('Performance workshop', 'Ask alumni to critique presence and communication.', 8, { GE: .44, 'Color Guard': .30 }, { GE: -.17 }),
    P('Open rehearsal with live critique', 'Try a high-pressure performance simulation.', 13, { GE: .76, ALL: .18 }, { ALL: -.20 })]),
  scene('tempo', 'Music', 'Tempo controversy', 'The ensemble is debating whether a faster tempo would improve a feature.', [
    P('Keep the comfortable tempo', 'Clean rhythmic detail and articulation.', 4, { 'Brass Performance': .30, PERC: .24 }, { PERC: -.05 }),
    P('Increase tempo slightly', 'Test the change with controlled reps.', 9, { 'Music Analysis': .66, PERC: .42 }, { MUSIC: -.26 }),
    P('Perform the intended faster tempo', 'Commit to the high-demand version.', 14, { MUSIC: .78, 'GE 2': .35 }, { MUSIC: -.50 })]),
  scene('quiet', 'Design', 'The quiet section needs direction', 'A quiet moment in the show loses attention in the stadium.', [
    P('Refine the existing phrasing', 'Make every note and gesture intentional.', 4, { 'GE 2': .40, 'Music Analysis': .20 }, { 'GE 2': -.08 }),
    P('Add a visual counterpoint', 'Connect the music to a new choreographic idea.', 9, { GE: .55, 'Color Guard': .35 }, { 'Color Guard': -.30 }),
    P('Recompose the transition', 'Build a dramatically different path to the impact.', 14, { GE: .96, 'Music Analysis': .66 }, { GE: -.58 })]),
  scene('finals-nerves', 'Members', 'Performance pressure', 'The corps is feeling the pressure as a major contest approaches.', [
    P('Reset and build confidence', 'Make the last block calm and focused.', 3, { ALL: .20 }, { ALL: -.04 }),
    P('Simulate the contest', 'Run a full warmup and performance sequence.', 8, { ALL: .34 }, { ALL: -.16 }),
    P('Practice the biggest risk', 'Use the remaining block to conquer a difficult phrase.', 13, { 'Brass Performance': .58, 'Visual Performance': .58, 'Color Guard': .45 }, { VIS: -.32 })]),
  scene('rival', 'Tour', 'Rival corps surges', 'A nearby rival posts a much higher-than-expected score, drawing attention to your approach.', [
    P('Stay on plan', 'Keep the group focused on its own improvement.', 4, { ALL: .18 }, { ALL: -.05 }),
    P('Focus on the weakest caption', 'Use the day for a targeted correction.', 8, { WEAKEST: .90 }, { WEAKEST: -.22 }),
    P('Make a statement', 'Redesign a high-impact moment to establish your own identity.', 14, { GE: 1.12, 'Music Analysis': .24 }, { GE: -.64 })]),
  scene('breakthrough', 'Members', 'An unexpected breakthrough', 'A previously inconsistent passage suddenly clicks in sectional rehearsal.', [
    P('Repeat and reinforce', 'Make the improvement dependable.', 3, { WEAKEST: .55 }, { WEAKEST: -.08 }),
    P('Expand it to the ensemble', 'Transfer the breakthrough to the entire show.', 8, { ALL: .37 }, { ALL: -.16 }),
    P('Raise the demand', 'Use the new confidence to push the hardest musical and visual moments.', 13, { VIS: .62, MUSIC: .46 }, { ALL: -.24 })]),
  scene('field-balance', 'Visual', 'The drill reads differently upstairs', 'From the press box, the intended visual hierarchy is unclear.', [
    P('Clarify forms', 'Focus on readable pictures and spacing.', 4, { 'Visual Performance': .48 }, { 'Visual Performance': -.08 }),
    P('Restage an effect', 'Move performers to the clearest part of the field.', 8, { 'Visual Analysis': .70, 'GE 1': .35 }, { 'Visual Performance': -.28 }),
    P('Rewrite the visual hierarchy', 'Make a bold new design statement.', 13, { 'Visual Analysis': 1.15, GE: .45 }, { VIS: -.45 })])
];

// This special event has an exact, non-randomized 20% gamble, with modifiers
// expressed per subcaption rather than per caption total.
const OATMEAL = scene('bad-oatmeal', 'Members',
  'The entire corps ate some bad oatmeal, does it mean anything?',
  'Was it an omen, or was breakfast just a little off?',
  [
    {label:'It means something', description:'Trust the oatmeal omen.', chance:20,
      success:{ALL:.05}, failure:{ALL:-.02}, perSubcaption:true},
    {label:'It is just oatmeal', description:'Carry on with the usual rehearsal plan.',
      chance:100, success:{}, failure:{}, perSubcaption:true}
  ]);
module.exports = { SCENARIOS, OATMEAL };
