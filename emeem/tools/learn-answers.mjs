/**
 * The answers of Learn mode, a second time.
 *
 * A wrong answer in a game that teaches is the worst fault there can be, so nothing in
 * here comes out of src/learn/steps.js or src/learn/words.js. It reads the line that
 * stands on the card, as a child does, and works out what has to be taken: sums with
 * whole numbers over whole numbers, so that 0.1 + 0.2 is 0.3; primes with a sieve;
 * squares by counting them. And what cannot be worked out, the words, is written out
 * here once more, by itself.
 */

/* ------------------------------------------------ numbers, as one over the other */
const gcd = (a, b) => (b ? gcd(b, a % b) : Math.abs(a));
const R = (n, d = 1) => { const g = gcd(n, d) || 1; return [n / g, d / g]; };
/** What a sign or a bit of a line is worth: "0.45", "3/8", "120". */
export const worth = (s) => { let m; if ((m = /^(\d+)\/(\d+)$/.exec(s))) return R(+m[1], +m[2]); if ((m = /^(\d+)\.(\d+)$/.exec(s))) return R(+(m[1] + m[2]), 10 ** m[2].length); if ((m = /^(\d+):(\d\d)$/.exec(s))) return R(m[1] * 60 + +m[2]); return /^\d+$/.test(s) ? R(+s) : null; };
export const same = (a, b) => !!a && !!b && a[0] === b[0] && a[1] === b[1];
const big = (a, b) => a[0] * b[1] - b[0] * a[1];

/** Works out "3 + 4 × 5", "(3 + 4) × 5", "3/4 of 20". Not by the left side first: by the rules. */
export function work(line) {
  const t = line.match(/\d+\/\d+|\d+\.\d+|\d+|[+\u2212\u00d7\u00f7()]|of/g) || []; let i = 0;
  const atom = () => { if (t[i] === '(') { i++; const v = plus(); i++; return v; } return worth(t[i++]); };
  const times = () => { let v = atom(); while (/^[\u00d7\u00f7]$|^of$/.test(t[i])) { const o = t[i++], w = atom(); v = o === '\u00f7' ? R(v[0] * w[1], v[1] * w[0]) : R(v[0] * w[0], v[1] * w[1]); } return v; };
  const plus = () => { let v = times(); while (t[i] === '+' || t[i] === '\u2212') { const o = t[i++], w = times(); v = R(v[0] * w[1] + (o === '+' ? 1 : -1) * w[0] * v[1], v[1] * w[1]); } return v; };
  const v = plus(); return i === t.length ? v : null;
}
/** Is "38 + 27 = 65" so? */
export const holds = (line) => { const s = line.split(' = '); return s.length === 2 && same(work(s[0]), work(s[1])); };

const sieve = Array(200).fill(true); sieve[0] = sieve[1] = false; for (let i = 2; i < 200; i++) if (sieve[i]) for (let j = i * 2; j < 200; j += i) sieve[j] = false;
export const prime = (n) => sieve[n];

/* ------------------------------------------------------------- words, once more */
const pairs = (s) => new Map(s.trim().split(/\s+/).map((x) => x.split(':')));
const PAST = pairs(`begin:began blow:blew break:broke bring:brought build:built buy:bought catch:caught choose:chose come:came dig:dug do:did draw:drew drink:drank drive:drove eat:ate fall:fell feed:fed feel:felt find:found
  fly:flew forget:forgot freeze:froze get:got give:gave go:went grow:grew have:had hear:heard hide:hid hold:held keep:kept know:knew leave:left lose:lost make:made meet:met pay:paid ride:rode ring:rang run:ran say:said see:saw sell:sold
  send:sent shake:shook sing:sang sit:sat sleep:slept slide:slid speak:spoke spend:spent stand:stood sweep:swept swim:swam take:took teach:taught tell:told think:thought throw:threw wear:wore win:won write:wrote`);
const MANY = pairs(`foot:feet mouse:mice tooth:teeth child:children goose:geese man:men woman:women sheep:sheep deer:deer fish:fish moose:moose leaf:leaves shelf:shelves half:halves loaf:loaves calf:calves elf:elves life:lives potato:potatoes tomato:tomatoes`);
/** By the rules of spelling, and a list of those that go their own way. */
const plural = (w) => MANY.get(w) || (/[^aeiou]y$/.test(w) ? w.slice(0, -1) + 'ies' : /(s|x|ch|sh)$/.test(w) ? w + 'es' : w + 's');
const OPPOSITE = pairs(`above:below add:subtract always:never arrive:leave asleep:awake before:after big:small brave:afraid buy:sell clean:dirty cold:hot dark:light day:night deep:shallow down:up dry:wet early:late east:west easy:hard fast:slow first:last float:sink floor:ceiling
  forward:backward front:back full:empty give:take happy:sad heavy:light high:low hot:cold in:out inside:outside laugh:cry left:right long:short lost:found loud:quiet many:few more:less near:far new:old night:day north:south open:closed out:in over:under polite:rude push:pull
  question:answer remember:forget sad:happy same:different save:spend sit:stand slow:fast small:big smooth:rough soft:hard start:stop strong:weak summer:winter sunrise:sunset sweet:sour tall:short thick:thin top:bottom true:false up:down wet:dry whisper:shout wide:narrow win:lose young:old`);
const SAME = pairs(`angry:mad mad:angry below:under big:large boat:ship brave:bold choose:pick cold:chilly couch:sofa cry:weep easy:simple end:finish fast:quick fix:repair funny:amusing get:receive gift:present happy:glad hard:difficult hurry:rush jump:leap kid:child kind:nice leave:depart loud:noisy make:create mistake:error
  near:close neat:tidy ocean:sea path:trail pretty:lovely pull:tug quiet:silent rabbit:bunny rescue:save rich:wealthy right:correct road:street rock:stone rug:carpet sad:unhappy scared:afraid shiny:gleaming shut:close silly:foolish small:little smart:clever stairs:steps start:begin story:tale strange:odd talk:speak taxi:cab
  throw:toss tired:sleepy trash:garbage trip:journey whole:entire woods:forest yell:shout`);
const STRONG = pairs(`angry:furious ask:beg bad:terrible big:enormous brave:fearless break:shatter bright:dazzling clean:spotless cold:freezing cool:icy cry:sob dirty:filthy drink:gulp eat:devour full:bursting funny:hilarious glow:blaze good:excellent happy:overjoyed hill:mountain hold:grip hot:boiling hungry:starving important:vital jump:leap lake:ocean like:love
  look:stare loud:deafening nice:wonderful old:ancient pretty:gorgeous pull:yank push:shove quiet:silent rain:downpour run:sprint sad:miserable small:tiny smart:brilliant snow:blizzard stone:boulder strong:mighty surprised:amazed talk:shout tasty:delicious throw:hurl tired:exhausted town:city walk:run warm:hot wash:scrub wet:soaked wind:hurricane`);
const ROOT = pairs(`aero:air anti:against aqua:water astro:star aud:hear auto:self bi:two bio:life cent:hundred circ:round cycle:wheel deca:ten dict:say dis:not ex:out form:shape geo:earth graph:write hexa:six hydro:water inter:between ject:throw kilo:thousand luna:moon mar:sea max:greatest meter:measure micro:small min:least mini:small mis:wrongly mot:move multi:many
  oct:eight penta:five phone:sound photo:light port:carry post:after pre:before quad:four rupt:break scope:see scrib:write semi:half sol:sun spect:look struct:build sub:under super:above tele:far terra:land therm:heat trans:across tri:three uni:one vis:see zoo:animal`);
/** Words that say nearly the same. Nobody who takes one for the other has made a mistake, so they may not lie beside each other. */
const CLUSTERS = `big large huge giant enormous|small little tiny|hot boiling burning|cold chilly freezing icy|fast quick rapid speedy|slow|happy glad joyful cheerful overjoyed|sad unhappy miserable|wet soaked damp|dry|in into inside|out outside|closed shut|open|full filled|empty|short|long|tall high|low|right|left|back rear|front|stop end finish|start begin|pull tug drag|push shove
  |take grab|give|lose|win|cry weep sob|laugh|dirty filthy messy|clean spotless neat tidy|far|near close|bottom|top|under below beneath|over above|late|early|quiet silent|loud noisy|last|first|old ancient|new|young|hard tough difficult|easy simple|soft fluffy|light|dark|heavy|false wrong|true right correct|after|before|outside|never|always|different|same equal|thin|thick|weak|strong mighty|narrow|wide broad|awake|asleep|sell|buy|found|lost missing
  |answer reply|question|winter|summer|forget|remember recall|sink|float|less fewer|more|few|many lots several|shout yell scream|whisper|rough|smooth|sour|sweet|ceiling|floor|leave depart go|arrive come|afraid scared|brave bold fearless|south|north|west|east|backward|forward|shallow|deep|subtract|add|spend|save keep|rude|polite kind nice|stand|sit|sunset dusk|sunrise dawn
  |mad angry furious|stone rock pebble|street road|bunny rabbit|leap jump hop|present gift|sleepy tired|ship boat|clever smart brilliant|speak talk|repair fix|pick choose|forest woods|sofa couch|rush hurry|toss throw hurl|lovely pretty beautiful gorgeous|create make|tale story|sea ocean|trail path|error mistake|odd strange|rescue save|journey trip|cab taxi|steps stairs|carpet rug|garbage trash|foolish silly|receive get|entire whole
  |wealthy rich|gleaming shiny|amusing funny hilarious|child kid|excellent wonderful good great fine|starving hungry|mountain hill|sprint run|boulder|exhausted|delicious tasty|terrible awful bad|gulp|city|devour|hurricane storm|downpour|blizzard|amazed surprised|shatter break|love|stare|deafening|dazzling bright|beg|grip hold|scrub wash|vital important|yank|blaze|bursting`.split('|').map((l) => l.trim().split(/\s+/));
export const near = (a, b) => CLUSTERS.some((c) => c.includes(a) && c.includes(b));
/** Of those that lie beside a stronger word: the ones that say less than it, and so may look like it. */
export const WEAKER = new Set(['damp', 'fine', 'okay', 'toss', 'hop', 'tidy', 'jog', 'cool', 'warm']);
const SPELLED = new Set(`said again friend could because people laugh busy climb listen knock wrong eight enough build guess ready heavy piece field caught taught thought bought through although beautiful answer island castle whistle often crumb autumn neighbor weigh straight daughter guitar quiet chocolate different favorite surprise believe special ocean station picture nature sugar science scissors weather breakfast minute library measure
  separate rhythm necessary weird receive beginning tomorrow address calendar similar schedule temperature language knowledge height disappear disappoint environment government rhyme mystery symbol delicious ancient patient grammar restaurant original particular probably variety vacuum parallel interrupt immediately opportunity definitely especially familiar foreign strength twelfth lightning jewelry leisure license guarantee exaggerate occasion recommend privilege accommodate mischievous sincerely courageous misspell yacht pigeon column success`.split(/\s+/));
const SHORTER = { 'will not': "won't", cannot: "can't", 'let us': "let's", 'I am': "I'm" };
const shorter = (w) => SHORTER[w] || w.replace(/ not$/, "n't").replace(/ is$/, "'s").replace(/ are$/, "'re").replace(/ (ha|wi)(ve|ll)$/, "'$2").replace(/ would$/, "'d");
const AFFIX = [[/^not (\w+)$/, (w) => 'un' + w], [/^(\w+) again$/, (w) => 're' + w], [/^the opposite of (\w+)$/, (w) => 'un' + w], [/^full of (\w+)$/, (w) => ({ thanks: 'thank' }[w] || w) + 'ful'], [/^without an? (\w+)$/, (w) => w + 'less'], [/^without (\w+)$/, (w) => ({ seeds: 'seed', wires: 'wire' }[w] || w) + 'less']];
/** What a part of a word means, by this list and not by the other. */
export const meaning = (part) => { if (part === 're') return 'again'; for (let n = part.length; n > 1; n--) if (ROOT.has(part.slice(0, n))) return ROOT.get(part.slice(0, n)); return ''; };
const DOES = pairs(`telescope:sees_far bicycle:two_wheels microscope:sees_tiny_things triangle:three_corners telephone:a_sound_from_far_away unicycle:one_wheel thermometer:measures_how_hot_it_is tricycle:three_wheels photograph:a_picture_made_with_light submarine:a_boat_under_the_sea semicircle:half_a_circle biology:the_study_of_life astronaut:a_sailor_among_the_stars octagon:eight_sides preview:see_it_before
  pentagon:five_sides geology:the_study_of_the_earth transport:carry_across review:look_at_it_again autograph:your_name,_written_by_yourself kilometer:a_thousand_meters transform:change_the_shape hexagon:six_sides centimeter:a_hundredth_of_a_meter export:carry_out_of_the_country kilogram:a_thousand_grams zoology:the_study_of_animals predict:say_it_before_it_happens uniform:one_look_for_everybody subway:a_train_under_the_street`);
/** What has to stand in the gap of a sentence, by what is round the gap. */
const has = (t, s) => s.some((x) => t.includes(x));
const PLACE = [
  ['its', (t) => has(t, ['licks ___ paw', 'built ___ nest', 'wags ___ tail', 'drops ___ leaves', 'lost ___ wheel', 'missing ___ cover', 'carries ___ house'])],
  ["it's", (t) => has(t, ['___ raining', '___ late', '___ snowing', '___ hot', '___ my turn', '___ here somewhere', '___ too hot'])],
  ['your', (t) => has(t, ['this ___ hat', 'on ___ shoes', 'like ___ idea', 'is ___ bike', 'Bring ___ book', 'use ___ pen', 'is ___ name'])],
  ["you're", (t) => has(t, ['hope ___ happy', 'when ___ ready', 'sure ___ right', '___ fast', 'think ___ early', 'if ___ hungry', 'think ___ next'])],
  ['their', (t) => has(t, ['lost ___ ball', 'ride ___ bikes', 'at ___ house', 'did ___ best', 'love ___ puppy', 'sold ___ toys', 'players won ___ game'])],
  ['there', (t) => has(t, ['over ___.', '___ is a', 'never been ___', 'Is ___ any', 'be ___ at', 'right ___.', '___ was a'])],
  ["they're", (t) => has(t, ['___ lost', '___ winning', '___ at home', '___ six', '___ asleep', '___ warm', 'when ___ happy'])],
  ["who's", (t) => has(t, ['___ coming', '___ hiding', '___ at the door', '___ ready to go'])],
  ['whose', (t) => has(t, ['___ turn it', '___ shoes these', '___ birthday', '___ bag'])],
];
const HEARD = new Map(`a ___ of shoes=pair|a ripe yellow ___=pear|Ships sail on the ___.=sea|I can ___ you.=see|The ___ shines all day.=sun|a mother and her ___=son|I have ___ shoes.=two|We walk ___ school.=to|I want some, ___.=too|Do you ___ my name?=know|I have ___ pencils.=no|Come over ___.=here|I ___ a bird singing.=hear|We ___ the game.=won|I have ___ sister.=one|An octopus has ___ arms.=eight|He ___ his lunch.=ate
my left and ___ hand=right|I ___ with a pencil.=write|The wind ___ hard.=blew|a bright ___ sky=blue|A ___ makes honey.=bee|I want to ___ an artist.=be|A dog has ___ legs.=four|This gift is ___ you.=for|The car is on the ___.=road|I ___ my bike.=rode|The dog wags its ___.=tail|a fairy ___=tale|Nice to ___ you.=meet|Lions eat ___.=meat|seven days in a ___=week|too ___ to lift it=weak|Bread is made of ___.=flour|Smell this red ___.=flower
We ___ bread at the store.=buy|Sit ___ me.=by|Wave and say ___.=bye|sixty minutes in an ___=hour|This is ___ house.=our|I ___ the answer.=knew|a ___ pair of shoes=new|a table made of ___=wood|I ___ like some milk.=would|a ___ in the forest=deer|my ___ old friend=dear|a big brown ___=bear|The tree is ___ in winter.=bare|We flew in a ___.=plane|a ___ white shirt=plain|Please ___ for me.=wait|the ___ of the heavy box=weight|The boat has a white ___.=sail|Toys are on ___ today.=sale
two ___ of chairs=rows|a red ___=rose|a ___ of cake=piece|___ and quiet=peace|The rabbit digs a ___.=hole|I ate the ___ pizza.=whole|She ___ the answer.=knows|a clown with a red ___=nose|My mom's sister is my ___.=aunt|a tiny ___ on a leaf=ant|I ___ you a letter.=sent|A penny is one ___.=cent|I ___ the ball.=threw|We walked ___ the tunnel.=through|Do you know ___ it is?=where|I ___ a warm hat.=wear|Walk up the ___.=stairs|He ___ out the window.=stares
Stars come out at ___.=night|a ___ in shining armor=knight|The ___ of 2 and 3 is 5.=sum|I want ___ juice.=some|Do not ___ the glass.=break|Push the ___ to stop.=brake|Brush your ___.=hair|A ___ looks like a rabbit.=hare|a ___ of water=pail|The moon looks ___.=pale`.replace(/\n/g, '|').split('|').map((x) => x.split('=')));

/* -------------------------------------------------------------- the whole question */
/**
 * What has to be taken: `{ row }` in this order, `{ any, need }` or `{ sum, from }`.
 * Out of the line on the card, what is drawn beside it, and nothing else.
 */
export function answer(q) {
  const t = q.title, lie = q.field, nums = (t.match(/\d+/g) || []).map(Number), pick = (f) => lie.filter(f), word = (t.match(/\u201c(.+?)\u201d/) || [])[1];
  let m;
  if (q.look) { if (/backwards/.test(t)) return { row: q.look.slice().reverse() }; if (/in all/.test(t)) { let n = 0; for (const x of q.look) n += +x; return { row: [String(n)] }; } return { row: [...q.look] }; }
  if (t === 'What time is it?') { const [, h, min] = q.id.split(':').map(Number); return { row: [`${h}:${min < 10 ? '0' : ''}${min}`] }; }
  if (t === 'How many cents?') { const [, a, b, c, d] = q.id.split(':').map(Number); let n = 0; for (const [k, v] of [[a, 25], [b, 10], [c, 5], [d, 1]]) for (let i = 0; i < k; i++) n += v; return { row: [String(n)] }; }
  if ((m = /^Make (\d+)$/.exec(t))) return { sum: +m[1], from: q.start.reduce((a, b) => a + b, 0) };
  if ((m = /^Count by (\d+)s$/.exec(t))) { const o = []; for (let v = q.from + +m[1]; o.length < 3; v += +m[1]) o.push(String(v)); return { row: o }; }
  if (t === 'Small to big') return { row: [...lie].sort((a, b) => big(worth(a), worth(b))) };
  if (t === 'Which is the greatest?') { const s = [...lie].sort((a, b) => big(worth(b), worth(a))); return { row: [s[0]], tie: s.length > 1 && same(worth(s[0]), worth(s[1])) }; }
  if ((m = /^Same as (\S+)$/.exec(t))) return { any: pick((f) => same(worth(f), worth(m[1]))), need: 1 };
  if ((m = /^Count by (\d+)s: which do you hit\?$/.exec(t))) return { any: pick((f) => { let v = +f; while (v > 0) v -= +m[1]; return v === 0; }), need: 3 };
  if ((m = /^Find factors of (\d+)$/.exec(t))) return { any: pick((f) => { let v = +m[1]; while (v > 0) v -= +f; return v === 0; }), need: 3 };
  if (t === 'Find the primes') return { any: pick((f) => prime(+f)), need: 3 };
  if (t === 'Which one is prime?') return { any: pick((f) => prime(+f)), need: 1 };
  if ((m = /^(\d+) to the nearest (\d+)$/.exec(t))) { let best = null; for (let v = 0; v <= 1100; v += nums[1]) { const d = Math.abs(v - nums[0]); if (!best || d <= best[1]) best = [v, d]; } return { row: [String(best[0])] }; }
  if ((m = /^(\d+) groups of (\d+)$/.exec(t))) { let n = 0; for (let i = 0; i < nums[0]; i++) n += nums[1]; return { row: [String(n)] }; }
  if ((m = /^(\d+) by (\d+)(?: by (\d+))?: how many (squares|cubes)\?$/.exec(t))) { let n = 0; for (let i = 0; i < nums[0]; i++) for (let j = 0; j < nums[1]; j++) for (let k = 0; k < (nums[2] || 1); k++) n++; return { row: [String(n)] }; }
  if ((m = /^(\d+) (more|less) than (\d+)$/.exec(t))) return { row: [String(m[2] === 'more' ? nums[1] + nums[0] : nums[1] - nums[0])] };
  if (/hundreds?|tens?|ones?/.test(t) && /^\d/.test(t)) { let n = 0; for (const [, k, w] of t.matchAll(/(\d+) (hundred|ten|one)/g)) n += +k * { hundred: 100, ten: 10, one: 1 }[w]; return { row: [String(n)] }; }
  // And now a line with a gap in it: whatever lies there is put in, and it is seen whether it is so.
  if (/\?/.test(t) && / = /.test(t) && /\d/.test(t)) return { any: pick((f) => holds(t.replace('?', f)) || (/= \?$/.test(t) && same(work(t.split(' = ')[0]), worth(f)))), need: 1 };

  if (['Spell it', 'Two words in one', 'Put it together'].includes(t)) return { spell: q.word, parts: t === 'Two words in one' ? 2 : 0 };
  if ((m = /^The opposite of/.exec(t))) return { row: [OPPOSITE.get(word)], unlike: 1 };
  if ((m = /^Means the same as/.exec(t))) return { row: [SAME.get(word)], unlike: 1, and: word };
  if (/^Much (more|smaller) than/.test(t)) return { row: [STRONG.get(word)], unlike: 1 };
  if ((m = /^Much bigger than a (\w+)$/.exec(t))) return { row: [STRONG.get(m[1])], unlike: 1 };
  if ((m = /^one (\w+), two \?$/.exec(t))) return { row: [plural(m[1])] };
  if ((m = /^Today I (\w+)\. Yesterday I ___\.$/.exec(t))) return { row: [PAST.get(m[1])] };
  if ((m = /^(\u201c(\w+)\u201d) in \u201c(.+)\u201d means \?$/.exec(t))) return { row: [ROOT.get(m[2])], in: [m[2], m[3]] };
  if (q.what === 'sound') return { row: [HEARD.get(t)] };
  if (q.what === 'belongs') { const l = PLACE.filter(([, f]) => f(t)); return { row: [l.length === 1 ? l[0][0] : '?'] }; }
  if (q.what === 'short') return { row: [shorter(t.replace(' = ?', ''))] };
  if (q.what === 'affix') { const l = AFFIX.filter(([r]) => r.test(t)); return { row: [l.length ? l[0][1](l[0][0].exec(t)[1]) : '?'] }; }
  if (q.what === 'parts') return { spell: [...DOES].filter(([, v]) => v.replace(/_/g, ' ') === t).map(([k]) => k)[0], parts: 2 };
  if (q.what === 'tricky' || q.what === 'hard') return { any: pick((f) => SPELLED.has(q.before + f + q.after)), need: 1 };
  return { row: ['?'] };
}

/** Everything a line of the card says that can be worked out. Gives back what is not so. */
export function untrue(line) {
  const bad = [], P = '(\\(?\\d[\\d./]*\\)?(?: (?:[+\u2212\u00d7\u00f7]|of) \\(?\\d[\\d./]*\\)?)+)';
  for (const m of line.matchAll(new RegExp(`${P} (?:=|is) (\\d+(?:[./]\\d+)?)`, 'g'))) if (!same(work(m[1]), worth(m[2]))) bad.push(m[0]);
  for (const m of line.matchAll(new RegExp(`(\\d+(?:[./]\\d+)?) = ${P}`, 'g'))) if (!same(work(m[2]), worth(m[1]))) bad.push(m[0]);
  for (const m of line.matchAll(/^(\d+[./]\d+) = (\d+[./]\d+)$/g)) if (!same(worth(m[1]), worth(m[2]))) bad.push(m[0]);
  for (const m of line.matchAll(/(\d+) \u00f7 (\d+) leaves (\d+)/g)) if (!(m[3] > 0) || m[1] - Math.floor(m[1] / m[2]) * m[2] !== +m[3]) bad.push(m[0]);
  return bad;
}

/* ------------------------------------------- does the help lead to the right one? */
/** What a dictionary has beside the word that is taught, or somebody could defend: it may not lie there as if it were wrong. */
const DEFENDED = { sang: ['sung'], deer: ['deers'], calves: ['calfs'], leaves: ['leafs'], mice: ['mouses'], 'laptop': ['desk', 'table', 'note'], super: ['greatest'], inter: ['across', 'many'] };
const GONE_WITH_HAVE = new Set('been gone seen eaten done given taken fallen ridden written swum sung flown grown known drawn thrown hidden begun rung blown broken spoken driven worn shaken chosen frozen forgotten drunk'.split(' '));
const factors = (n) => { let k = 0; for (let i = 1; i <= n; i++) { let v = n; while (v > 0) v -= i; if (v === 0) k++; } return k; };
const digit = (n, at) => +(String(n).split('').reverse()[at] || 0);
const less = (x, y) => big(worth(x), worth(y)) < 0;
/**
 * Three readers went through all the questions, and nearly everything they found was in the
 * help: a line that is true of a stone beside the right one as well, or that cannot be done.
 * Gives back what is the matter with `h`, the help for `q`, as far as that can be worked out.
 */
export function misleads(q, h) {
  const bad = [], t = q.title, want = q.want[0], rest = q.more; let m;
  if (/^Exactly two factors/.test(h)) { for (const f of rest) if (factors(+f) === 2) bad.push(`${f} has two factors too`); for (const w of q.want) if (factors(+w) !== 2) bad.push(`${w} has not two`); }
  if (/itself go into/.test(h)) bad.push('is true of 1 as well');
  if ((m = /^(\d+) or (\d+): which is nearer\?$/.exec(h))) { const n = parseInt(t, 10), [a, b] = [+m[1], +m[2]]; if (!(a < n && n < b) || Math.abs(a - n) === Math.abs(b - n) || String(Math.abs(a - n) < Math.abs(b - n) ? a : b) !== want) bad.push('the nearer one is not it'); }
  if (/nearer to/.test(h)) bad.push('something beside it may be nearer');
  if (/^Look at the tenths/.test(h)) for (const f of rest) if ((f.split('.')[1] || '0')[0] >= want.split('.')[1][0]) bad.push(`${f} has as many tenths`);
  if (/^Same tenths/.test(h) && !rest.some((f) => f.split('.')[1][0] === want.split('.')[1][0])) bad.push('none has the same tenths');
  if ((m = /^(Multiply|Divide) top and bottom/.exec(h))) { const [a, b] = /(\d+)\/(\d+)/.exec(t).slice(1).map(Number), [c, d] = want.split('/').map(Number); let way = 0; for (let k = 2; k < 13; k++) if (m[1] === 'Multiply' ? a * k === c && b * k === d : c * k === a && d * k === b) way = k; if (!way) bad.push(`no number does that from ${a}/${b} to ${c}/${d}`); }
  if ((m = /^(\S+) is (\S+)\. Find another (\S+)$/.exec(h)) && !(m[2] === m[3] && same(worth(m[1]), worth(m[2])) && same(worth(m[2]), worth(want)) && t.includes(m[1]))) bad.push('that is not so');
  if ((m = /^(\d+) \u00d7 (\d+) is (\d+), so (\d+) \u00d7 (\d+) on top$/.exec(h)) && (m[2] !== m[5] || m[4] * m[5] !== +want || t !== `${m[4]}/${m[1]} = ?/${m[3]}`)) bad.push('that is not the top');
  if ((m = /is (\d+)\. Take that (\d+) times$/.exec(h)) && m[1] * m[2] !== +want) bad.push('that is not the part');
  if ((m = /^No (tens|ones): put a 0/.exec(h)) && (digit(want, m[1] === 'tens' ? 1 : 0) !== 0 || t.includes(m[1].slice(0, 3)))) bad.push('there are some');
  if (/^Hundreds, tens, ones: in/.test(h) && want.includes('0')) bad.push('does not say what to do with nothing');
  const sum = /^(\d+) ([+\u2212]) (\d+) = \?$/.exec(t);
  if (sum) {
    const [a, b] = [+sum[1], +sum[3]];
    if (/break a ten/.test(h) && !digit(a, 1)) bad.push('there is no ten to break');
    if (/No tens to break/.test(h) && (digit(a, 1) || digit(a, 0) >= digit(b, 0))) bad.push('there are tens, or none is needed');
    if (/then the tens$/.test(h) && a > 99) bad.push('forgets the hundreds');
    if (/^(Ones first|Ones, then)/.test(h) && (sum[2] === '+' ? [0, 1, 2].some((k) => digit(a, k) + digit(b, k) > 9) : [0, 1, 2].some((k) => digit(a, k) < digit(b, k)))) bad.push('does not say what to carry or to break');
  }
  if ((m = /^(\d+) (more|less) than (\d+)$/.exec(t)) && /a new ten$/.test(h) && digit(want, 1) === 0) bad.push('it is a new hundred');
  if (/\b1 (tens|ones|hundreds)\b/.test(h)) bad.push('one is not many');
  if (/^(\d+) more to go/.test(h) && parseInt(h, 10) !== 100 - q.total) bad.push('it is not that many');
  if (/^Which one is the biggest/.test(h) && !/bigger/.test(t) || /^Which one is the smallest/.test(h) && !/smaller/.test(t) || /^Which one is the most/.test(h) && /bigger|smaller/.test(t)) bad.push('asks for something else than the card');
  if (q.what === 'belongs' && /^(their|there)$/.test(want) && !/their means/.test(h)) bad.push('does not tell there from their');
  if (/open a|nearer to|by the same$|Same on top|of those$| dot\b|the \( \)|went$|full of it|turns it round|of its own$|sound the same/.test(h)) bad.push('is said in a way a reader stumbled over');
  const root = q.what === 'root' ? t.slice(1).split('\u201d')[0] : q.what === 'two' ? q.want.join('') : want;
  for (const f of DEFENDED[root] || []) if (rest.includes(f)) bad.push(`${f} can be defended`);
  return bad;
}
/** And what is said to somebody who took `sign`. */
export function slights(q, sign, says) {
  if (q.what === 'past' && GONE_WITH_HAVE.has(sign) && !/needs have: I have /.test(says)) return `${sign} is a word, and is only called ${says}`;
  if (q.what === 'round') { const u = +/nearest (\d+)/.exec(q.title)[1], off = digit(sign, 0) || (u === 100 && digit(sign, 1)); if (!!off !== /is not a (ten|hundred)$/.test(says)) return `${sign}: ${says}`; }
  if (sign === '1' && /prime/.test(q.title) && !/one factor/.test(says)) return 'does not say why 1 is no prime';
  return '';
}
