/**
 * learn/words.js - the words of Learn mode, for grades 2 to 5.
 *
 * All of them are written out here by hand, the right ones and the ones that lie
 * beside them, because what lies beside the right one is where the learning is: it is
 * what a child gets who makes the usual mistake. Nothing is made up by a rule that
 * could make up something that is right as well. American spelling; no word that
 * frightens, none that is rude, none about a body, a religion or a group of people.
 *
 * tools/learn-node.mjs reads all of it, and with --words writes the whole list down
 * in plain lines for somebody to read through.
 */
const lines = (s) => s.trim().split(/\s*\n\s*/);
const bits = (s) => s.trim().split(/\s+/);

/* ---------------------------------------------------------- grade 2: spelling
 * The stones of it with a dash between them, after the slash the stone a child puts
 * there who goes by the sound alone, and then the picture. Where that would make
 * another real word (plain, dear, beech) a less likely one is taken. The phone's own
 * pictures, so that they look like the ones children know; '*' is drawn in
 * ui/learnPictures.js. Nothing newer than what a six-year-old phone can show. */
const SPELL_LIST = `
b-ee/ea🐝 t-r-ee/ea🌳 c-ow/ou🐮 m-oo-n/ue🌙 r-ai-n/ay🌧️ b-oa-t/ow⛵ c-a-k-e/ai🍰 b-oo-k/ue📖 g-oa-t/ow🐐 k-i-t-e/ie🪁 sh-ee-p/ea🐑 l-ea-f/ee🍁
b-i-k-e/ie🚲 c-oa-t/ow🧥 t-r-ai-n/ay🚂 ph-o-n-e/oa📱 b-oo-t/ue👢 s-t-ar/or⭐ m-ai-l/ay📬 r-o-s-e/oa🌹 s-oa-p/ow🧼 c-or-n/ar🌽 k-ey/ee🔑 ow-l/ou🦉
s-n-ai-l/ay🐌 b-o-n-e/oa🦴 w-a-v-e/ai🌊 g-a-m-e/ai🎮 s-p-oo-n/ue🥄 h-or-s-e/ar🐴 g-l-o-b-e/oa🌍 h-ou-s-e/ow🏠 m-ou-s-e/ow🐭 c-l-ou-d/ow☁️ p-ie/y🥧 d-ee-r/ie🦌
p-l-a-n-e/ay✈️ sh-ir-t/er👕 c-ou-ch/ow🛋️ c-r-ow-n/ou👑 b-ea-ch/ie🏖️ r-oa-d/ow🛣️ th-r-ee/ea* s-k-a-t-e/ai⛸️ wh-a-l-e/ai🐳 p-l-a-t-e/ai🍽️ s-m-i-l-e/ie🙂 ch-ai-r/ea🪑
b-r-oo-m/ue🧹 s-ea-t/ee💺 ch-ee-s-e/ea🧀 f-l-ow-er/ou🌸 sh-ow-er/ou🚿 ea-g-l-e/ee🦅 t-ur-t-l-e/er🐢 j-ui-c-e/oo🧃`;

/* ------------------------------------------------- grade 2: two words in one */
const TWO_LIST = `
rain+bow🌈 wind cloud / sun+flower🌻 star tree / snow+man⛄ ice boy / foot+ball🏈 shoe hat / pan+cake🥞 pot pie / cup+cake🧁 mug pie / sea+shell🐚 sand snail
pop+corn🍿 sweet seed / tea+cup🍵 milk bowl / basket+ball🏀 bag hoop / base+ball⚾ bat game / lady+bug🐞 girl bee / butter+fly🦋 bread wing / pine+apple🍍 tree pear
air+plane✈️ sky wing / sail+boat⛵ wind ship / note+book📓 page read / back+pack🎒 front bag / mail+box📫 stamp flag / rain+drop💧 snow splash / snow+flake❄️ ice star
book+mark🔖 page flag / key+board⌨️ lock type / sun+set🌇 moon sky / bath+tub🛁 soap sink / lap+top💻 knee screen / pea+nut🥜 bean seed / hand+shake🤝 arm hello
water+melon🍉 juice lemon / straw+berry🍓 grass plum / skate+board🛹 wheel plank / snow+board🏂 ice ski / news+paper📰 read page / foot+prints👣 sand track
sun+glasses🕶️ moon window / neck+tie👔 shirt knot / hand+bag👜 arm sack / suit+case🧳 coat bag / head+phones🎧 hat music / stop+watch⏱️ go clock / clip+board📋 pen list
flash+light🔦 spark lamp / light+bulb💡 glow lamp / speed+boat🚤 fast ship / motor+bike🏍️ engine wheel / rail+road🛤️ train street / chop+sticks🥢 cut fork
hedge+hog🦔 bush pig / cheese+burger🍔 milk bread / grass+hopper🦗 leaf jumper / wrist+watch⌚ arm clock / fire+works🎆 smoke star / drum+stick🍗 chicken bone`;

/* ------------------------------------------------------ grade 2: the opposite
 * The word, its opposite, and three that are not: one of them is mostly a word that
 * means the same, which is what somebody takes who has not read to the end. */
const OPPOSITE_LIST = `
hot>cold warm sunny fire
big>small large huge round
up>down over high top
day>night noon week sun
fast>slow quick run race
happy>sad glad smile funny
wet>dry rain damp soap
in>out into inside near
open>closed door wide hello
cold>hot cool icy snow
small>big tiny little round
night>day dark moon sleep
slow>fast late lazy turtle
sad>happy cry lonely tired
dry>wet dusty sandy warm
down>up under low fall
out>in away outside far
full>empty heavy filled much
long>short far line ruler
tall>short high long big
left>right turn side hand
front>back first face side
start>stop begin go first
push>pull shove press move
give>take gift share send
win>lose prize race first
laugh>cry joke smile giggle
clean>dirty neat wash shiny
near>far close next by
top>bottom lid high roof
over>under above across up
high>low tall up top
early>late soon morning first
loud>quiet noisy shout big
first>last next winner one
new>old fresh shiny now
young>old baby little new
easy>hard simple quick fun
soft>hard fluffy gentle pillow
dark>light black night dim
heavy>light strong large stone
true>false real honest sure
before>after early first ago
inside>outside into within room
always>never often ever usually
same>different equal twin like
thick>thin wide heavy deep
strong>weak mighty tough big
wide>narrow broad long big
asleep>awake tired bed dream
buy>sell pay shop spend
lost>found missing hidden gone
question>answer ask why quiz
summer>winter spring warm beach
remember>forget think know recall
float>sink swim boat drift
more>less extra much most
many>few lots several much
whisper>shout quiet talk secret
smooth>rough soft flat silky
sweet>sour sugar candy tasty
floor>ceiling ground carpet wall
arrive>leave reach come visit
brave>afraid bold strong hero
above>below over high sky
north>south east west map
east>west north south sun
forward>backward ahead onward front
deep>shallow low under ocean
add>subtract plus sum count
save>spend keep bank coin
polite>rude kind nice gentle
sit>stand chair rest bench
sunrise>sunset morning dawn sky`;

/* ----------------------------------------------------- grade 2: more than one */
const PLURAL_LIST = `
cat>cats cates caties
toy>toys toies toyes
box>boxes boxs boxies
foot>feet foots feets
mouse>mice mices mouse
tooth>teeth tooths teeths
child>children childs childrens
baby>babies babys babyes
fox>foxes foxs foxies
dish>dishes dishs dishies
sheep>sheep sheeps sheepes
goose>geese gooses geeses
man>men mans mens
woman>women womans womens
puppy>puppies puppys puppyes
bus>buses buss busies
wish>wishes wishs wishies
peach>peaches peachs peachies
key>keys keies keyes
leaf>leaves leafes leavs
deer>deer deeres deer's
fish>fish fishs fishen
pony>ponies ponys ponyes
city>cities citys cityes
bench>benches benchs benchies
watch>watches watchs watchies
glass>glasses glasss glassies
shelf>shelves shelfs shelfes
half>halves halfs halfes
loaf>loaves loafs loafes
bunny>bunnies bunnys bunnyes
cherry>cherries cherrys cherryes
berry>berries berrys berryes
fly>flies flys flyes
penny>pennies pennys pennyes
party>parties partys partyes
story>stories storys storyes
monkey>monkeys monkies monkeyes
day>days daies dayes
boy>boys boies boyes
brush>brushes brushs brushies
branch>branches branchs branchies
lunch>lunches lunchs lunchies
dress>dresses dresss dressies
class>classes classs classies
potato>potatoes potatos potaties
tomato>tomatoes tomatos tomaties
calf>calves calfes calvs
elf>elves elfs elfes
life>lives lifes livess
moose>moose mooses meese
family>families familys familyes
candy>candies candys candyes
daisy>daisies daisys daisyes
donkey>donkeys donkies donkeyes
turkey>turkeys turkies turkeyes`;

/* -------------------------------------------------------- grade 3: yesterday */
const PAST_LIST = `
go>went goed gone
run>ran runned rans
see>saw seed seen
eat>ate eated eaten
come>came comed camed
make>made maked maden
get>got getted gots
do>did doed done
say>said sayed sed
give>gave gived given
take>took taked taken
sit>sat sitted satted
find>found finded founded
tell>told telled tolded
fall>fell falled fallen
catch>caught catched cought
ride>rode rided ridden
write>wrote writed written
sing>sang singed sanged
swim>swam swimmed swum
win>won winned wonned
dig>dug digged dugged
fly>flew flied flown
grow>grew growed grown
know>knew knowed known
draw>drew drawed drawn
throw>threw throwed thrown
buy>bought buyed buyt
think>thought thinked thunk
bring>brought bringed brang
build>built builded builted
send>sent sended sented
keep>kept keeped kepted
sleep>slept sleeped slepted
feel>felt feeled felted
leave>left leaved lefted
lose>lost losed losted
meet>met meeted metted
stand>stood standed stooded
hold>held holded helded
hide>hid hided hidden
hear>heard heared herd
begin>began beginned begun
drink>drank drinked dranked
ring>rang ringed rung
blow>blew blowed blown
break>broke breaked broken
speak>spoke speaked spoken
drive>drove drived driven
teach>taught teached teacht
sell>sold selled solded
wear>wore weared worn
feed>fed feeded fedded
pay>paid payed paied
shake>shook shaked shaken
slide>slid slided slidded
sweep>swept sweeped swepted
spend>spent spended spented
choose>chose choosed chosen
freeze>froze freezed frozen
forget>forgot forgetted forgotten
have>had haved hadded`;

/* --------------------------------------------------- grade 3: the same sound
 * The words with what they mean, then one that sounds nearly so, then the sentences,
 * each with the one word that can be right in it. */
const SOUND_LIST = `
pair=two together, pear=a fruit + paper | a ___ of shoes:pair | a ripe yellow ___:pear
sea=the ocean, see=with your eyes + she | Ships sail on the ___.:sea | I can ___ you.:see
sun=in the sky, son=a parent's boy + soon | The ___ shines all day.:sun | a mother and her ___:son
two=the number 2, to=toward, too=also | I have ___ shoes.:two | We walk ___ school.:to | I want some, ___.:too
know=have it in mind, no=not any + now | Do you ___ my name?:know | I have ___ pencils.:no
hear=with your ears, here=in this place + her | Come over ___.:here | I ___ a bird singing.:hear
one=the number 1, won=came first + once | We ___ the game.:won | I have ___ sister.:one
eight=the number 8, ate=had a meal + at | An octopus has ___ arms.:eight | He ___ his lunch.:ate
write=with a pencil, right=not left + ride | my left and ___ hand:right | I ___ with a pencil.:write
blue=a color, blew=what wind did + blob | The wind ___ hard.:blew | a bright ___ sky:blue
be=become, bee=it makes honey + bed | A ___ makes honey.:bee | I want to ___ an artist.:be
four=the number 4, for=to be given to + far | A dog has ___ legs.:four | This gift is ___ you.:for
road=for cars, rode=sat on it + rod | The car is on the ___.:road | I ___ my bike.:rode
tail=at the end of a dog, tale=a story + tall | The dog wags its ___.:tail | a fairy ___:tale
meet=say hello, meat=food + met | Nice to ___ you.:meet | Lions eat ___.:meat
week=seven days, weak=not strong + wake | seven days in a ___:week | too ___ to lift it:weak
flower=it grows, flour=for baking + floor | Bread is made of ___.:flour | Smell this red ___.:flower
by=next to, buy=pay for, bye=see you | We ___ bread at the store.:buy | Sit ___ me.:by | Wave and say ___.:bye
hour=sixty minutes, our=it belongs to us + or | sixty minutes in an ___:hour | This is ___ house.:our
new=not old, knew=had it in mind + now | I ___ the answer.:knew | a ___ pair of shoes:new
wood=from a tree, would=a polite way to ask + word | a table made of ___:wood | I ___ like some milk.:would
deer=an animal, dear=loved + deep | a ___ in the forest:deer | my ___ old friend:dear
bear=an animal, bare=with nothing on it + born | a big brown ___:bear | The tree is ___ in winter.:bare
plane=it flies, plain=with no pattern + plan | We flew in a ___.:plane | a ___ white shirt:plain
wait=stay until then, weight=how heavy + what | Please ___ for me.:wait | the ___ of the heavy box:weight
sail=on a boat, sale=things cost less + sell | The boat has a white ___.:sail | Toys are on ___ today.:sale
rose=a flower, rows=lines + rise | two ___ of chairs:rows | a red ___:rose
piece=a part, peace=no fighting + pace | a ___ of cake:piece | ___ and quiet:peace
hole=an empty place, whole=all of it + hold | The rabbit digs a ___.:hole | I ate the ___ pizza.:whole
nose=you smell with it, knows=has it in mind + noise | She ___ the answer.:knows | a clown with a red ___:nose
ant=an insect, aunt=in the family + and | My mom's sister is my ___.:aunt | a tiny ___ on a leaf:ant
sent=mailed, cent=one penny + center | I ___ you a letter.:sent | A penny is one ___.:cent
threw=with the arm, through=in one side and out the other + though | I ___ the ball.:threw | We walked ___ the tunnel.:through
wear=have clothes on, where=in which place + were | Do you know ___ it is?:where | I ___ a warm hat.:wear
stairs=steps, stares=looks and looks + stars | Walk up the ___.:stairs | He ___ out the window.:stares
night=it is dark, knight=with a shield + neat | Stars come out at ___.:night | a ___ in shining armor:knight
some=a little, sum=what it adds up to + same | The ___ of 2 and 3 is 5.:sum | I want ___ juice.:some
break=make it crack, brake=it stops a car + brag | Do not ___ the glass.:break | Push the ___ to stop.:brake
hair=on your head, hare=like a rabbit + here | Brush your ___.:hair | A ___ looks like a rabbit.:hare
pail=a bucket, pale=with little color + pal | a ___ of water:pail | The moon looks ___.:pale`;

/* ------------------------------------------------- grade 3: un- re- -ful -less */
const AFFIX_LIST = `
unhappy=not happy|happyful rehappy
redo=do again|undo doful
helpful=full of help|helpless unhelp
unkind=not kind|kindful rekind
reread=read again|unread readful
careful=full of care|careless recare
unfair=not fair|fairless refair
refill=fill again|unfill fillful
careless=without care|careful uncare
unlucky=not lucky|relucky luckful
replay=play again|unplay playful
joyful=full of joy|joyless rejoy
unsafe=not safe|safeful resafe
rebuild=build again|unbuild buildful
endless=without an end|endful unend
untrue=not true|retrue trueless
rewrite=write again|unwrite writeful
hopeful=full of hope|hopeless unhope
unable=not able|reable ableful
retell=tell again|untell tellful
fearless=without fear|fearful refear
unclear=not clear|reclear clearful
reheat=heat again|unheat heatful
colorful=full of color|colorless uncolor
uneven=not even|reeven evenful
restart=start again|unstart startful
cloudless=without a cloud|cloudful recloud
untie=the opposite of tie|retie tieful
repaint=paint again|unpaint paintful
thankful=full of thanks|thankless unthank
unpack=the opposite of pack|repack packful
reopen=open again|unopen openful
useful=full of use|useless reuse
unlock=the opposite of lock|relock lockful
reuse=use again|unuse useful
useless=without use|useful reuse
unwrap=the opposite of wrap|rewrap wrapful
recount=count again|uncount countless
playful=full of play|replay playless
unload=the opposite of load|reload loadful
reload=load again|unload loadful
harmless=without harm|harmful unharm
unplug=the opposite of plug|replug plugful
repack=pack again|unpack packful
peaceful=full of peace|peaceless unpeace
unbutton=the opposite of button|rebutton buttonful
rename=name again|unname nameless
powerful=full of power|powerless unpower
seedless=without seeds|seedful reseed
unusual=not usual|reusual usualful
spotless=without a spot|spotful unspot
cheerful=full of cheer|cheerless uncheer
sleepless=without sleep|sleepful unsleep
wonderful=full of wonder|wonderless unwonder
wireless=without wires|wireful rewire
colorless=without color|colorful recolor`;

/* --------------------------------------------------- grade 3: the same meaning */
const SAME_LIST = `
big>large small round heavy
happy>glad sad angry sleepy
small>little huge round new
fast>quick slow early strong
start>begin stop wait rest
shut>close open push break
rock>stone sand hill grass
angry>mad calm happy shy
loud>noisy quiet large angry
end>finish begin middle open
road>street river field house
rabbit>bunny puppy fox mouse
yell>shout whisper sing listen
jump>leap walk fall sit
easy>simple hard long slow
near>close far over behind
gift>present party card candy
sad>unhappy glad calm proud
scared>afraid brave angry tired
tired>sleepy awake strong busy
boat>ship car wheel bridge
kind>nice mean rich brave
smart>clever silly kind fast
quiet>silent noisy slow dark
talk>speak listen write hear
fix>repair break paint throw
choose>pick lose drop wait
below>under above beside behind
hard>difficult easy simple boring
woods>forest beach farm desert
couch>sofa bed table lamp
cold>chilly hot windy dark
hurry>rush wait rest walk
throw>toss catch roll kick
neat>tidy messy pretty empty
pretty>lovely plain tidy small
make>create break find lose
pull>tug push lift hold
story>tale poem song picture
ocean>sea river island desert
path>trail forest bridge gate
right>correct wrong early maybe
mistake>error answer test rule
strange>odd normal lovely round
brave>bold shy weak lazy
rescue>save chase hide lose
trip>journey hotel map ticket
taxi>cab bus train driver
stairs>steps door floor roof
rug>carpet curtain wall blanket
trash>garbage treasure basket paper
silly>foolish wise quiet neat
get>receive give send hide
leave>depart arrive wait return
whole>entire half broken first
cry>weep laugh sing smile
rich>wealthy poor kind famous
shiny>gleaming dull rough dark
funny>amusing sad serious noisy
kid>child adult teacher doctor`;

/* -------------------------------------------------------- grade 3: short for */
const SHORT_LIST = `
do not>don't dont do'nt
is not>isn't isnt is'nt
I am>I'm Im I'am
it is>it's its its'
did not>didn't didnt did'nt
he is>he's hes his
cannot>can't cant ca'nt
she is>she's shes she'is
are not>aren't arent are'nt
you are>you're your youre
was not>wasn't wasnt was'nt
we are>we're were wer'e
that is>that's thats that'is
I will>I'll I'l Iwill
has not>hasn't hasnt has'nt
let us>let's lets let'us
they are>they're there theyre
does not>doesn't doesnt dosen't
what is>what's whats what'is
we will>we'll well we'l
have not>haven't havent have'nt
I have>I've Ive I'hve
you will>you'll youll you'l
were not>weren't werent were'nt
there is>there's theres theirs
will not>won't wont willn't
she will>she'll shell she'l
had not>hadn't hadnt had'nt
you have>you've youve you'hve
who is>who's whose whos
could not>couldn't couldnt could'nt
he will>he'll he'l he'wll
we have>we've weve we'hve
would not>wouldn't wouldnt would'nt
they will>they'll theyll they'l
where is>where's wheres where'is
should not>shouldn't shouldnt should'nt
they have>they've theyve they'hve
it will>it'll itll it'l
I would>I'd Id I'ld
here is>here's heres here'is
you would>you'd youd you'ld
she would>she'd shed she'ld
he would>he'd hed he'ld
we would>we'd wed we'ld
they would>they'd theyd they'ld
must not>mustn't mustnt must'nt
how is>how's hows how'is`;

/* ------------------------------------------- grade 4: long words out of parts */
const CHUNK_LIST = `
rock-et/it🚀 rab-bit/bet🐰 dol-phin/fin🐬 tur-tle/tul🐢 car-rot/rut🥕 trac-tor/ter🚜 mag-net/nit🧲 bas-ket/kit🧺 pen-guin/gwin🐧 trum-pet/pit🎺 pret-zel/sel🥨 gui-tar/gee🎸 sand-wich/which🥪 moun-tain/ten🏔️
ba-nan-a/nann🍌 to-ma-to/may🍅 po-ta-to/tay🥔 el-e-phant/fant🐘 um-brel-la/brell☂️ di-no-saur/sore🦕 but-ter-fly/flie🦋 pump-kin/ken🎃 kan-ga-roo/rue🦘 cam-er-a/kam📷 bat-ter-y/ree🔋 com-put-er/kom🖥️
ham-burg-er/berg🍔 lol-li-pop/lee🍭 u-ni-corn/you🦄 vi-o-lin/vy🎻 pi-an-o/ann🎹 go-ril-la/rill🦍 co-co-nut/knut🥥 fla-min-go/goe🦩 vol-ca-no/vole🌋 tri-an-gle/try🔺 croc-o-dile/dyle🐊 tel-e-phone/fone☎️
bi-cy-cle/sy🚲 cal-en-dar/der📅 choc-o-late/lit🍫 broc-co-li/brock🥦 am-bu-lance/lanse🚑 par-a-chute/shute🪂 en-ve-lope/loap✉️ spa-ghet-ti/get🍝 tel-e-scope/skope🔭 mi-cro-scope/my🔬 mi-cro-phone/fone🎤
sax-o-phone/fone🎷 sat-el-lite/light🛰️ fac-to-ry/ree🏭 sta-di-um/stay🏟️ av-o-ca-do/doe🥑 hel-i-cop-ter/copp🚁 mo-tor-cy-cle/sy🏍️ tel-e-vi-sion/shun📺 cat-er-pil-lar/kat🐛 ther-mom-e-ter/thur🌡️ rhi-noc-er-os/rye🦏`;

/* ------------------------------------------------ grades 4 and 5: tricky spots
 * The word with its hard part between the brackets, what it means, and what a child
 * writes there who goes by the sound. */
const TRICKY_LIST = `
s{ai}d=told them|e ay ie
ag{ai}n=one more time|e ie a
fr{ie}nd=somebody you like|ei e ee
c{oul}d=was able to|oo ou uo
bec{au}se=for the reason that|aw o ou
p{eo}ple=more than one person|ee ea e
l{augh}=what you do at a joke|aff agh arf
b{u}sy=with a lot to do|i ui e
cli{mb}=go up a tree|m mn mm
li{st}en=use your ears|s ss sn
{kn}ock=what you do at a door|n gn nk
{wr}ong=not right|r rr rw
{eigh}t=one more than seven|ai ay a
en{ough}=as much as you need|uff ugh off
b{ui}ld=put blocks together|i iu ue
g{ue}ss=say it without being sure|e ea eu
r{ea}dy=all set to go|e ae ai
h{ea}vy=hard to lift|e ee ae
p{ie}ce=one part of it|ei ee e
f{ie}ld=a wide place of grass|ei ee ea
c{augh}t=got the ball|ough aw ot
t{augh}t=helped them learn|ough aw ot
th{ough}t=had an idea|augh aw ot
b{ough}t=paid for it|augh aw ot
thr{ough}=in one side and out the other|oo ue ugh
alth{ough}=in spite of the fact that|oe ow oo
b{eau}tiful=very, very pretty|ue ew u
an{sw}er=it comes after a question|s ss ws
i{sl}and=land with water around it|l ll ls
ca{st}le=the home of a king|s ss sl
whi{st}le=blow a tune|s ss sl
o{ft}en=many times|ff f fn
cru{mb}=a tiny bit of bread|m mm me
autu{mn}=after summer|m mm nm
n{eigh}bor=lives next door|ay ei ai
w{eigh}=find out how heavy|ae ai aigh
str{aigh}t=not bent|eigh ei igh
d{augh}ter=a girl in the family|ough aw ot
g{ui}tar=you strum its strings|i ee iu
qu{ie}t=with no noise|ei ee ea
choc{o}late=sweet and brown|e i a
diff{er}ent=not the same|ar ur r
fav{or}ite=the one you like best|er ur ar
su{rpr}ise=you did not expect it|pr rp ppr
bel{ie}ve=think it is true|ei ee ea
spe{ci}al=not like the others|sh ti si
o{ce}an=a very big sea|sh ti ci
sta{ti}on=where trains stop|sh ci si
pic{ture}=you draw it|cher shure chur
na{ture}=trees, rivers, birds|cher chure tur
{s}ugar=it makes things sweet|sh ch ss
s{ci}ence=finding out how things work|i si cy
{sc}issors=they cut paper|s ss c
w{ea}ther=sun, rain or snow|ei ee ae
br{ea}kfast=the first meal|e ee ae
min{u}te=sixty seconds|i e ui
lib{rary}=a place full of books|ary erry rery
mea{su}re=find out how long|zu shu sh`;
const HARD_LIST = `
sep{a}rate=not together|e i u
{rhy}thm=the beat of the music|ry ri rhi
ne{cess}ary=you cannot do without it|ces sess ccess
w{ei}rd=very strange|ie ee ea
rec{ei}ve=get something|ie ee ea
begi{nn}ing=the start|n gn nm
to{morr}ow=the day after today|mor mmor mmorr
a{dd}ress=where you live|d dr rd
calend{ar}=it shows the months|er or ur
simil{ar}=almost the same|er or iar
{sch}edule=a plan with times|sk sh sc
temp{era}ture=how hot or cold it is|ra re ura
lang{ua}ge=English is one|a au we
know{ledge}=all that you know|lege lige ledg
h{eigh}t=how tall it is|igh ie ei
disa{pp}ear=go out of sight|p ph pb
di{sa}ppoint=let somebody down|ssa sap se
envi{ron}ment=land, air and water|ro rone rn
gover{nm}ent=it runs a country|m nn mm
{rhy}me=what cat and hat do|ry rhi rie
myst{ery}=a puzzle to solve|ry ary erry
s{y}mbol=a sign that stands for something|i ie e
deli{ci}ous=very good to eat|sh ti si
an{ci}ent=very, very old|sh ti si
pa{ti}ent=good at waiting|sh ci si
gramm{ar}=the rules of a language|er or ur
rest{au}rant=where you go to eat|a o ou
orig{i}nal=the very first one|e a u
partic{u}lar=this one and no other|a e i
prob{ab}ly=most likely|a ub eb
var{ie}ty=many different kinds|i ei ee
vac{uu}m=it cleans the carpet|u oo ue
para{ll}el=lines that never meet|l rl ln
inte{rr}upt=break in when others talk|r rh re
i{mm}ediately=right now|m nm mn
o{pp}ortunity=a good chance|p ph pb
defin{ite}ly=for sure|ate it ent
espe{ci}ally=most of all|sh ti si
famil{iar}=well known to you|ier ar ear
for{eign}=from another country|ien en ain
stren{gth}=being strong|th nth ght
twel{fth}=after the eleventh|th vth ft
light{n}ing=a flash in the sky|in an nin
je{wel}ry=rings and necklaces|wle wl wal
l{ei}sure=free time|ie ea ee
li{cens}e=you need one to drive|sens sins senc
g{ua}rantee=a promise that it works|a au ue
exa{gg}erate=make it sound bigger|g j dg
o{cc}asion=a special event|c k ck
reco{mm}end=say that it is good|m mn nm
privi{lege}=a special right|ledge lige lage
acco{mm}odate=have room for|m mn nm
mis{chie}vous=full of tricks|chei che chee
sin{cere}ly=how you end a letter|cer ser sere
courag{eous}=very brave|ous ious eus
mi{ss}pell=write it the wrong way|s sp ssp
y{ach}t=a big, fancy boat|o a atch
pi{ge}on=a gray city bird|dg j gi
colu{mn}=a tall round post|m mm nm
su{cc}ess=it went well|c x ck`;

/* ----------------------------------------------------- grade 4: stronger words
 * One of the three that lie beside it is mostly a weaker one, or one that is only as
 * strong. '~' is for things, which are not stronger but larger. */
const STRONG_LIST = `
cold>freezing cool warm dry
big>enormous little wide medium
hot>boiling warm cool sunny
small>tiny large round medium
wet>soaked damp dry misty
good>excellent fine bad okay
hungry>starving full thirsty tasty
~hill>mountain bump step ditch
run>sprint jog walk stop
~stone>boulder pebble sand brick
dirty>filthy dusty clean brown
throw>hurl toss catch drop
tired>exhausted awake lazy calm
angry>furious annoyed calm sorry
~lake>ocean puddle pond stream
happy>overjoyed pleased sad calm
old>ancient new used young
funny>hilarious serious odd clever
tasty>delicious bland salty fresh
jump>leap hop step fall
bad>terrible good strange weak
drink>gulp sip pour spill
clean>spotless tidy messy empty
~town>city village street house
quiet>silent noisy calm slow
eat>devour nibble cook chew
wind>hurricane breeze cloud rain
rain>downpour drizzle cloud mist
snow>blizzard flurry rain frost
warm>hot cool cold damp
cool>icy warm mild breezy
surprised>amazed bored ready curious
break>shatter crack bend fix
like>love enjoy dislike know
push>shove tap pull hold
look>stare glance blink hide
sad>miserable cheerful sleepy quiet
pretty>gorgeous plain nice neat
smart>brilliant foolish quick careful
loud>deafening noisy quiet soft
bright>dazzling dim shiny pale
ask>beg wonder answer tell
hold>grip touch drop wave
talk>shout whisper mumble listen
wash>scrub rinse dry wet
strong>mighty weak heavy firm
brave>fearless shy careful nervous
nice>wonderful rude okay quiet
important>vital small useful extra
pull>yank touch push hold
glow>blaze flicker fade dim
full>bursting empty half ready
walk>run stroll sit crawl
cry>sob sniff laugh sigh`;

/* --------------------------------------------- grade 5: what the parts mean
 * What it means, two words it is in, and behind the '#' the family of its meaning:
 * two of one family never lie together, for the one would do for the other. And behind
 * the '!' what somebody could defend for this word alone: a superstar is one of the
 * greatest, and what is international goes across, and is many. */
const ROOT_LIST = `
tele=far|telescope|telephone#way
bi=two|bicycle|biplane
micro=small|microscope|microphone#little
photo=light|photograph|photocopy#sky
tri=three|triangle|tricycle
sub=under|submarine|subway#place
bio=life|biology|biography#live
aqua=water|aquarium|aquatic#wet
pre=before|preview|preschool#when
auto=self|automatic|autograph
geo=earth|geography|geology#wet
uni=one|unicycle|uniform
graph=write|paragraph|autograph
phone=sound|telephone|microphone#sense
scope=see|telescope|microscope#sense
port=carry|transport|portable#move
multi=many|multiply|multicolored
therm=heat|thermometer|thermos#sky
oct=eight|octopus|octagon
ex=out|exit|export#place
astro=star|astronaut|astronomy#sky
mini=small|minibus|miniature#little
semi=half|semicircle|semifinal
trans=across|transport|transfer#way
cent=hundred|century|centimeter
mis=wrongly|misspell|misplace#no
dis=not|disagree|dislike#no
struct=build|structure|construct
meter=measure|thermometer|speedometer
kilo=thousand|kilogram|kilometer
cycle=wheel|bicycle|tricycle#round
post=after|postpone|postscript#when
inter=between|international|intermission#place!across,many
vis=see|visible|vision#sense
aud=hear|audience|audio#sense
spect=look|inspect|spectator#sense
super=above|superstar|supervisor#place!greatest
mot=move|motor|motion#move
circ=round|circle|circus#round
form=shape|uniform|transform#round
sol=sun|solar|solstice#sky
mar=sea|marine|submarine#wet
zoo=animal|zoology|zookeeper#live
anti=against|antifreeze|antivirus#no
rupt=break|erupt|interrupt
dict=say|dictionary|predict#sense
ject=throw|eject|project#move
scrib=write|scribble|describe
hydro=water|hydroplane|hydropower#wet
quad=four|quadruple|quadrangle
penta=five|pentagon|pentathlon
hexa=six|hexagon|hexagonal
deca=ten|decade|decathlon
max=greatest|maximum|maximize#little
min=least|minimum|minimize#little
luna=moon|lunar|lunar eclipse#sky
terra=land|terrarium|terrace#wet
aero=air|aerobics|aerosol#sky`;
const PARTS_LIST = `
sees far:tele+scope|micro phone
two wheels:bi+cycle|tri angle
sees tiny things:micro+scope|tele phone
three corners:tri+angle|bi cycle
a sound from far away:tele+phone|micro scope
one wheel:uni+cycle|bi form
measures how hot it is:thermo+meter|photo cycle
three wheels:tri+cycle|bi angle
a picture made with light:photo+graph|tele meter
a boat under the sea:sub+marine|trans meter
half a circle:semi+circle|tri angle
the study of life:bio+logy|geo naut
a sailor among the stars:astro+naut|photo graph
eight sides:octa+gon|penta logy
see it before:pre+view|post dict
five sides:penta+gon|octa gram
the study of the earth:geo+logy|bio naut
carry across:trans+port|photo form
look at it again:re+view|pre port
your name, written by yourself:auto+graph|photo meter
a thousand meters:kilo+meter|centi gram
change the shape:trans+form|tele port
six sides:hexa+gon|octa logy
a hundredth of a meter:centi+meter|kilo gram
carry out of the country:ex+port|uni form
a thousand grams:kilo+gram|milli meter
the study of animals:zoo+logy|geo keeper
say it before it happens:pre+dict|re view
one look for everybody:uni+form|trans cycle
a train under the street:sub+way|tele port`;

/* ------------------------------------------------------ grade 5: its and it's */
const ITS = {
  its: ['it belongs to it', "it's its' it"], "it's": ['it is', "its its' it"],
  your: ['it belongs to you', "you're you yours"], "you're": ['you are', 'your you yours'],
  their: ['it belongs to them', "there they're"], there: ['in that place', "their they're"], "they're": ['they are', 'their there'],
  whose: ['who owns it', "who's who whos"], "who's": ['who is', 'whose who whos'],
};
const ITS_LIST = `
The cat licks ___ paw.:its
I think ___ raining.:it's
Is this ___ hat?:your
I hope ___ happy.:you're
The kids lost ___ ball.:their
Put the box over ___.:there
I think ___ lost.:they're
The bird built ___ nest.:its
Hurry, ___ late!:it's
Put on ___ shoes.:your
Say when ___ ready.:you're
They ride ___ bikes.:their
Look, ___ is a rainbow!:there
Look, ___ winning!:they're
The dog wags ___ tail.:its
Look, ___ snowing!:it's
I like ___ idea.:your
I am sure ___ right.:you're
We played at ___ house.:their
I have never been ___.:there
I hope ___ at home.:they're
Guess ___ coming to dinner.:who's
Ask ___ turn it is.:whose
The tree drops ___ leaves.:its
Eat it while ___ hot.:it's
Where is ___ bike?:your
Wow, ___ fast!:you're
The girls did ___ best.:their
Is ___ any milk?:there
The twins say ___ six.:they're
The car lost ___ wheel.:its
Yes, ___ my turn.:it's
Bring ___ book.:your
I think ___ early.:you're
They love ___ puppy.:their
We will be ___ at noon.:there
Shh, ___ asleep.:they're
I know ___ hiding there.:who's
I know ___ shoes these are.:whose
The book is missing ___ cover.:its
I know ___ here somewhere.:it's
May I use ___ pen?:your
Tell me if ___ hungry.:you're
My friends sold ___ toys.:their
Stand right ___.:there
Eat them while ___ warm.:they're
A snail carries ___ house.:its
Stop, ___ too hot!:it's
What is ___ name?:your
I think ___ next.:you're
The players won ___ game.:their
Once ___ was a king.:there
Dogs bark when ___ happy.:they're
See ___ at the door.:who's
Guess ___ birthday it is.:whose
Ask ___ ready to go.:who's
Find out ___ bag this is.:whose`;

/* ------------------------------------------------------------- made readable */
/** word -> its picture, or '' where the picture is one of ours. */
export const PICTURES = new Map();
const drawn = (w, p) => { PICTURES.set(w, p === '*' ? '' : p); };
const spelt = (list) => bits(list).map((s) => { const [, a, trap, p] = s.match(/^([a-z-]+)\/([a-z]+)(.+)$/u), parts = a.split('-'), word = parts.join(''); drawn(word, p); return [word, { parts, trap }]; });
/** word, answer and what lies beside it, one to a line. */
const plain = (list) => lines(list).map((s) => { const [a, b] = s.split('>'), [right, ...beside] = bits(b), big = a[0] === '~'; return [big ? a.slice(1) : a, { right, beside, big }]; });
const gapped = (list) => lines(list).map((s) => { const [w, a, b] = s.split(/[=|]/), [, before, part, after] = w.match(/^(.*)\{(.*)\}(.*)$/); return [before + part + after, { before, part, after, clue: a, beside: bits(b) }]; });
const M = (entries) => { const m = new Map(entries); if (m.size !== entries.length) throw new Error('learn/words.js: twice the same'); return m; };

export const SPELL = M(spelt(SPELL_LIST));
export const CHUNKS = M(spelt(CHUNK_LIST));
export const TWO = M(lines(TWO_LIST).join(' / ').split(' / ').map((s) => { const [, a, b, p, rest] = s.match(/^([a-z]+)\+([a-z]+)(\S+) (.+)$/u); drawn(a + b, p); return [a + b, { parts: [a, b], beside: bits(rest) }]; }));
export const OPPOSITE = M(plain(OPPOSITE_LIST));
export const PLURAL = M(plain(PLURAL_LIST));
export const PAST = M(plain(PAST_LIST));
/** What is no yesterday, but is a word, and goes with "have". Somebody who takes it is half right, and is told so. */
export const HAVE = new Set('gone seen eaten done given taken fallen ridden written swum flown grown known drawn thrown hidden begun rung blown broken spoken driven worn shaken chosen frozen forgotten'.split(' '));
export const SAME = M(plain(SAME_LIST));
export const SHORT = M(plain(SHORT_LIST));
export const STRONG = M(plain(STRONG_LIST));
export const AFFIX = M(lines(AFFIX_LIST).map((s) => { const [w, clue, b] = s.split(/[=|]/); return [w, { clue, beside: bits(b) }]; }));
export const TRICKY = M(gapped(TRICKY_LIST));
export const HARD = M(gapped(HARD_LIST));
export const ROOTS = M(lines(ROOT_LIST).map((s) => { const [, w, means, a, b, kin, not] = s.match(/^(\w+)=(\w+)\|([^|]+)\|([^#]+)(?:#(\w+))?(?:!([\w,]+))?$/); return [w, { means, words: [a, b], kin: kin || means, not: (not || '').split(',') }]; }));
export const PARTS = M(lines(PARTS_LIST).map((s) => { const [, clue, a, b, rest] = s.match(/^(.+):(\w+)\+(\w+)\|(.+)$/); return [a + b, { clue, parts: [a, b], beside: bits(rest) }]; }));
/** What the words that sound alike mean: what the card says to somebody who took the other one. */
export const GLOSS = new Map();
const sentence = (s) => { const i = s.lastIndexOf(':'); return [s.slice(0, i), s.slice(i + 1)]; };
export const SOUND = M(lines(SOUND_LIST).flatMap((l) => {
  const [head, ...sent] = l.split(' | '), [alike, near] = head.split(' + '), words = alike.split(', ').map((x) => { const [w, g] = x.split('='); GLOSS.set(w, g); return w; });
  return sent.map((s, i) => { const [text, right] = sentence(s); return [`${right}:${i}`, { text, right, beside: [...words.filter((w) => w !== right), ...(near ? [near] : [])] }]; });
}));
for (const w in ITS) if (!GLOSS.has(w)) GLOSS.set(w, ITS[w][0]);
export const BELONGS = M(lines(ITS_LIST).map((s, i) => { const [text, right] = sentence(s); return [`${right}:${i}`, { text, right, beside: bits(ITS[right][1]) }]; }));

/* ---------------------------------------------------------- what looks alike */
/** Letters that are one another in a mirror. They never lie about together. */
const MIRRORS = ['bd', 'pq', 'bp', 'dq'];
/** And letters that are only nearly the same: never put down next to one that is needed. */
const ALIKE = [...MIRRORS, 'nu', 'hn', 'mn', 'mw', 'il', 'ij', 'lt', 'uv', 'vy', 'vw', 'ad', 'aq', 'gq', 'ao', 'ce', 'co', 'fl', 'ft', 'gp', 'gy', 'nr', 'xz', 'jy', 'kx', 'sz', 'ag', 'dp', 'hk', 'bh', 'eo', 'oq', 'dl', 'bl', 'ci', 'rt', 'au', 'ae'];
const has = (list, a, b) => list.some((p) => (p[0] === a && p[1] === b) || (p[0] === b && p[1] === a));
const any = (list, a, b) => [...a].some((x) => [...b].some((y) => x === y || has(list, x, y)));
export const mirrored = (a, b) => a !== b && a.length === 1 && b.length === 1 && has(MIRRORS, a, b);
/** Could a child take one for the other, or is one of them in the other? */
export const alike = (a, b) => any(ALIKE, a, b);

/** What a row of letters must not happen to spell, read from left to right. */
const RUDE = /shit|piss?|ass|tit|cum|bum|butt|fag|gay|sex|poo|pee|fart|crap|damn|hell|hate|die|dead|kill|gun|god|nig|fuk|fuc|coc|cok|dik|dic|slut|suc|nud|rape|wtf/;
export const seemly = (row) => !RUDE.test(row.join(''));
/** The same for whole words, each on a stone of its own: "class" is no harm. */
export const proper = (w) => !/^(shit.*|piss.*|ass(es)?|tits?|cum|bums?|butts?|fag.*|sex.*|poo+p?|pee|farts?|crap|damn|hell|kill.*|guns?|god|nigg.*|fu[ck]k?|cock|dick|sluts?|suck.*|nude|rape|drunk|dead|hate|blood|ghost|devil|witch|dumb|stupid|fat|ugly)$/.test(w);
