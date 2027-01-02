/**
 * What the rivals say. Each has one way of talking, whatever the track, the time of day or the car they turn up in, so
 * nothing here names a place, an hour or a car. In a full grid a driver can beat you without winning, so nobody claims to.
 * After a race not one of them is modest, whichever way it went.
 */
export interface Voice {
  /** Before a race: the first words between you. */
  hello: string;
  /** They asked for this one. */
  again: string;
  /** You ran into them last time. */
  knocked: string;
  /** You finished ahead of them last time. */
  sore: [string, string];
  /** They finished ahead of you last time. */
  smug: [string, string];
  /** After a race: you beat them. */
  beaten: [string, string];
  /** They beat you. */
  ahead: [string, string];
  /** There was nothing in it, whoever it was. They want another go. */
  close: string;
  /** You have beaten them three times running. */
  respect: string;
}

export const VOICES: Record<string, Voice> = {
  Kai: {
    hello: 'Kai. Remember it, you’ll be reading it off the results.',
    again: 'Told you I wanted another go. No excuses this time.',
    knocked: 'You leaned on me last time. I lean back.',
    sore: ['Last time was a warm-up. This is the race.', 'Enjoyed it? Good. That was the last one you get.'],
    smug: ['Back for more? I like that about you.', 'Same plan as last time. I go, you watch.'],
    beaten: ['I let you have that. It was getting sad to watch.', 'One time! Frame it, because it’s never happening again.'],
    ahead: ['Too slow on the gas. Everybody is, next to me.', 'Was that your top speed? That’s adorable.'],
    close: 'Half a car? I wasn’t even trying! Again, right now!',
    respect: 'Fine. You’re almost as good as me. Almost.',
  },
  Reina: {
    hello: 'Reina. I don’t make mistakes, so you’ll have to be quick.',
    again: 'We have something to finish. A clean race, please.',
    knocked: 'There is a dent in my door with your name on it.',
    sore: ['I went over our last race. I know where you found the time.', 'One loss is information. I’ve used it.'],
    smug: ['Have you been practising? I have.', 'You were close to good last time. Close.'],
    beaten: ['Enjoy it. I’ve already worked out how you lose the next one.', 'You were faster. I was still better.'],
    ahead: ['I’d give you notes, but we’d be here all year.', 'Brake once, turn once. A child could do it.'],
    close: 'I don’t do close. One more, and I’ll correct that.',
    respect: 'You’re the only one out here worth my tyres.',
  },
  Jun: {
    hello: 'Jun. I don’t talk much. Watch the car.',
    again: 'I kept thinking about our last one. Let’s do it again.',
    knocked: 'Leave me a car’s width. That’s all I ask.',
    sore: ['I changed one thing since last time. You’ll see it.', 'I was slow last time. I didn’t like it.'],
    smug: ['You’ll be closer this time. Not close enough.', 'Same again, then.'],
    beaten: ['I was bored. It won’t happen twice.', 'Hm. Even I have to blink.'],
    ahead: ['I didn’t look back once. Why would I?', 'You were racing. I was just driving.'],
    close: 'That close is an insult. To me. Again.',
    respect: 'I used to forget your name. Not any more.',
  },
  Nico: {
    hello: 'Nico! If I’m sideways, I’m fine. If I’m straight, worry.',
    again: 'Round two! I even cleaned the windscreen.',
    knocked: 'You hit me last time! It was a good hit, but still.',
    sore: ['I let style get in the way last time. I’ll do it again, too.', 'New tyres. They won’t last, but neither will you.'],
    smug: ['You looked great from up ahead. Tiny, but great.', 'Careful, last time I nearly tried.'],
    beaten: ['You won on time. I won on style. Guess what they’ll remember.', 'Yeah, but did you see my angle? Nobody was watching you.'],
    ahead: ['Sideways half the way and still ahead of you!', 'You should thank me. That was a free lesson.'],
    close: 'I was showing off and it was STILL close! Again!',
    respect: 'You’re ruining my reputation. I had a really good one.',
  },
  Alex: {
    hello: 'Alex. There’s one way past me, and I’m parked in it.',
    again: 'You, me and one way past. Try it again.',
    knocked: 'Bumping me won’t open the door. It never has.',
    sore: ['You got by once. I’ve closed that gap.', 'Last time I left the door open. My mistake.'],
    smug: ['Still looking for the way past? There isn’t one.', 'You know how this goes. Settle in behind.'],
    beaten: ['I opened the door for you. You’re welcome.', 'One gap, once. Don’t get used to it.'],
    ahead: ['You had the speed. I had the road. I always have the road.', 'I could park this thing and you’d still be behind it.'],
    close: 'I don’t share. Not even a photo finish. Again.',
    respect: 'Nobody gets past me. You’re becoming a problem.',
  },
  Mika: {
    hello: 'Mika. No hurry. It only matters who’s ahead at the end.',
    again: 'I’ve been looking forward to this. Take your time.',
    knocked: 'Gently this time. We both have to drive home.',
    sore: ['I saved too much last time. Not today.', 'It worked for you once. Let’s see about twice.'],
    smug: ['Last time ended well. For me, I mean.', 'Keep some nitro back. A free tip.'],
    beaten: ['I gave you a head start. Too kind of me.', 'Enjoy it. I only lose when I’m being polite.'],
    ahead: ['I was half asleep, and you were still behind me.', 'You were quick. I was inevitable.'],
    close: 'So little between us, and I’d barely woken up. Again?',
    respect: 'You made me try. I hate trying.',
  },
  Leon: {
    hello: 'Leon. I don’t lift. Do what you want with that.',
    again: 'Me and you. No lifting, no crying.',
    knocked: 'Touch me again and see who stays on the road.',
    sore: ['You got lucky. Say it. No? Fine, I’ll show you.', 'I’ve been angry since last time. It’s good for me.'],
    smug: ['You again? Didn’t learn much, did you.', 'I’ll leave you some road. Behind me.'],
    beaten: ['No. No! You don’t beat ME! Run it back!', 'Lucky. Say it. You got LUCKY.'],
    ahead: ['That’s what flat out looks like. You wouldn’t know.', 'Go home. Leave the keys.'],
    close: 'That’s not a result, that’s an insult. Again!',
    respect: 'I hate you. I hate that you’re good. Get out of my sight.',
  },
  Marlow: {
    hello: 'Name’s Marlow. Mind the noise, it comes with the car.',
    again: 'Figured you’d show. Let’s settle this proper.',
    knocked: 'You scratched the old girl last time. She remembers.',
    sore: ['I never heard the end of it last time. Your turn.', 'Even an old dog gets mad, you know.'],
    smug: ['Brought some luck this time?', 'Back again. I admire a stubborn streak.'],
    beaten: ['You get to tell people about that one. Once.', 'Even I’m allowed one bad day every ten years.'],
    ahead: ['I was winning these before you could reach the pedals, kid.', 'That’s your best? I’ve had tougher trips to the shops.'],
    close: 'Thinner than a coat of paint, and it’s MY paint. Again.',
    respect: 'Nobody does that to me. Nobody. Who ARE you?',
  },
  Tess: {
    hello: 'Hi, I’m Tess! Good luck. You’ll need most of it.',
    again: 'You came! Right, no holding back. Promise?',
    knocked: 'Bit rough last time, weren’t you? I can do rough.',
    sore: ['I owe you one. I always pay.', 'I practised. A lot. Because of you.'],
    smug: ['Cheer up, last time wasn’t that bad. Was it?', 'I’d go easy on you, but you’d notice.'],
    beaten: ['Aw, you beat me! Tell your mum, she’ll be so proud.', 'I’m smiling because I know how the next one ends.'],
    ahead: ['Oh, bless. You really thought you had a chance.', 'You were so close! Not really. I’m being nice.'],
    close: 'I was waving at people and you still only just managed! Again!',
    respect: 'You’re actually good. Don’t let it go to your head, like I did.',
  },
  Idris: {
    hello: 'Idris. A pleasure. Do try to stay in sight.',
    again: 'I dislike loose ends. Shall we?',
    knocked: 'I had the bodywork redone. Let’s not repeat it.',
    sore: ['I don’t often lose. I’m told it builds character.', 'I collect rare things. Last time isn’t one I’ll keep.'],
    smug: ['We both know the way this goes. After me.', 'Persistent. I do value that.'],
    beaten: ['Do enjoy it. I’ll simply buy a faster one.', 'You may tell people you’ve met me. That’s the real prize.'],
    ahead: ['My watch cost more than your car. It keeps better time, too.', 'Nothing personal. You were simply beneath me.'],
    close: 'That margin is embarrassing. For you, naturally. Again?',
    respect: 'At this rate I may have to learn your name.',
  },
  Dax: {
    hello: 'Dax! Big engine, big mouth. You’ll love me.',
    again: 'Ladies and gentlemen, the rematch! Try to look nervous.',
    knocked: 'You bent my car! Do you know how much car that is?',
    sore: ['Last time they cheered for you. I’ve had a word with them.', 'Somebody beat me last time. I forget who. Was it you?'],
    smug: ['They’re still talking about last time. Well, I am.', 'Want an autograph before or after?'],
    beaten: ['Did you see that? They’re STILL looking at me!', 'I let the little people win sometimes. It’s called charity.'],
    ahead: ['Thank you, thank you! You were a lovely warm-up act.', 'Don’t be sad. Not everybody gets to lose to me.'],
    close: 'They loved that! Mostly me! We can’t leave it there. Encore!',
    respect: 'Fine. You can be in my film. A small part.',
  },
  Yuki: {
    hello: 'Yuki. I’ll be off the line before you finish reading this.',
    again: 'I’ve been counting the tenths since last time. Ready?',
    knocked: 'You cost me three tenths with that bump. I counted.',
    sore: ['I found two tenths. I think they were yours.', 'I’ve run that race in my head forty times. I win now.'],
    smug: ['I know exactly how much faster you need to be.', 'How are your reactions? Mine are fine, thanks.'],
    beaten: ['I gave you two tenths out of pity. You used them all.', 'Impossible. I checked the numbers. I’m still better.'],
    ahead: ['I counted how far back you were. I ran out of numbers.', 'You react like somebody’s reading it to you.'],
    close: 'You don’t get to be that close to me! Again! Again!',
    respect: 'You’re in my notebook now. One page. Don’t get excited.',
  },
  Sol: {
    hello: 'I’m Sol! I only know one speed, hope you like it.',
    again: 'There you are! I’ve been waiting for this.',
    knocked: 'That tap last time? Cute. My turn.',
    sore: ['You took my good mood last time. I want it back.', 'No plan, no brakes, no hard feelings.'],
    smug: ['You look tense. Is it me? It’s me.', 'Stay close this time, it’s lonely up there.'],
    beaten: ['Ha! Take it. I was dancing for half of that.', 'You won? I thought we were still warming up!'],
    ahead: ['I had one hand on the wheel. One!', 'Look at you! So serious, and so slow.'],
    close: 'I sang the whole way and it was still close! One more!',
    respect: 'You scare me a bit. Nobody scares me. Do it again.',
  },
};
