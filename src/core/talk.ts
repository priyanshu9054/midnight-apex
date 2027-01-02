/**
 * What the rivals say. Each has one way of talking, whatever the track, the time of day or the car they turn up in, so
 * nothing here names a place, an hour or a car. In a full grid a driver can beat you without winning, so nobody claims to.
 * After a race they speak out loud, and not one of them is modest, whichever way it went. Those lines are recordings of
 * real people, so what is written here is what was said. `art/scripts/make_voices.py` cuts them and has the same words.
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
  /** Out loud, after a race: you beat them. */
  beaten: string[];
  /** They beat you. */
  ahead: string[];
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
    beaten: ['You’re kidding… Oh, come on!', 'Huh? Got lucky…'],
    ahead: ['Yeah, that’s right! I’ll catch you later, ’kay?', 'Yo! Did ya miss me? Ha ha!'],
    close: 'No way, dude. Alright, let’s do it!',
    respect: 'I mean, you’re pretty cool…',
  },
  Reina: {
    hello: 'Reina. I don’t make mistakes, so you’ll have to be quick.',
    again: 'We have something to finish. A clean race, please.',
    knocked: 'There is a dent in my door with your name on it.',
    sore: ['I went over our last race. I know where you found the time.', 'One loss is information. I’ve used it.'],
    smug: ['Have you been practising? I have.', 'You were close to good last time. Close.'],
    beaten: ['Hmph. Nice day today, don’t you think?', 'Hmph, no! Don’t do anything reckless.'],
    ahead: ['Finally decided to show up, did you?', 'Another day’s work done.', 'Are you struggling with that, there?'],
    close: 'Hmm, I can’t see why not. It’s your call.',
    respect: 'I never thought of doing it that way.',
  },
  Jun: {
    hello: 'Jun. I don’t talk much. Watch the car.',
    again: 'I kept thinking about our last one. Let’s do it again.',
    knocked: 'Leave me a car’s width. That’s all I ask.',
    sore: ['I changed one thing since last time. You’ll see it.', 'I was slow last time. I didn’t like it.'],
    smug: ['You’ll be closer this time. Not close enough.', 'Same again, then.'],
    beaten: ['Ermm… Hmph.', 'Uh-huh… (Clears throat)'],
    ahead: ['Phew… Ha haa!', 'Ha, ha, ha.'],
    close: 'Huh? Hmph!',
    respect: 'Hmm… Yeah.',
  },
  Nico: {
    hello: 'Nico! If I’m sideways, I’m fine. If I’m straight, worry.',
    again: 'Round two! I even cleaned the windscreen.',
    knocked: 'You hit me last time! It was a good hit, but still.',
    sore: ['I let style get in the way last time. I’ll do it again, too.', 'New tyres. They won’t last, but neither will you.'],
    smug: ['You looked great from up ahead. Tiny, but great.', 'Careful, last time I nearly tried.'],
    beaten: ['Wow! Ha ha! Good luck.', 'Huh? Nah. No way.'],
    ahead: ['Hi! Bye! Ha ha ha!', 'All done! See ya!'],
    close: 'Woo! Okay! Let’s go!',
    respect: '(Sighs) Okay. You got it.',
  },
  Alex: {
    hello: 'Alex. There’s one way past me, and I’m parked in it.',
    again: 'You, me and one way past. Try it again.',
    knocked: 'Bumping me won’t open the door. It never has.',
    sore: ['You got by once. I’ve closed that gap.', 'Last time I left the door open. My mistake.'],
    smug: ['Still looking for the way past? There isn’t one.', 'You know how this goes. Settle in behind.'],
    beaten: ['No. No way. Not happening.', '(Clears throat) Sorry. Not for me.'],
    ahead: ['Three, two, one, go. Goodbye.', 'So long. Take care. Ha ha!'],
    close: 'Alright. Get ready.',
    respect: 'Hmm. Okay. Great.',
  },
  Mika: {
    hello: 'Mika. No hurry. It only matters who’s ahead at the end.',
    again: 'I’ve been looking forward to this. Take your time.',
    knocked: 'Gently this time. We both have to drive home.',
    sore: ['I saved too much last time. Not today.', 'It worked for you once. Let’s see about twice.'],
    smug: ['Last time ended well. For me, I mean.', 'Keep some nitro back. A free tip.'],
    beaten: ['(Sighs) Okay. Take care.', 'Hmm. Nah. Not for me.'],
    ahead: ['Hello? Ha ha! See ya!', 'Sorry! Ha ha! Ta-ta!'],
    close: 'Huh? No way. Get ready.',
    respect: 'Wow. Okay. You got it.',
  },
  Leon: {
    hello: 'Leon. I don’t lift. Do what you want with that.',
    again: 'Me and you. No lifting, no crying.',
    knocked: 'Touch me again and see who stays on the road.',
    sore: ['You got lucky. Say it. No? Fine, I’ll show you.', 'I’ve been angry since last time. It’s good for me.'],
    smug: ['You again? Didn’t learn much, did you.', 'I’ll leave you some road. Behind me.'],
    beaten: ['No! Never!', 'No way! Can’t do that!'],
    ahead: ['Finished! Ha ha! So long.', 'Woo! New high score! Later!'],
    close: 'Not happening! Get ready!',
    respect: 'Yeah. Okay. Later.',
  },
  Marlow: {
    hello: 'Name’s Marlow. Mind the noise, it comes with the car.',
    again: 'Figured you’d show. Let’s settle this proper.',
    knocked: 'You scratched the old girl last time. She remembers.',
    sore: ['I never heard the end of it last time. Your turn.', 'Even an old dog gets mad, you know.'],
    smug: ['Brought some luck this time?', 'Back again. I admire a stubborn streak.'],
    beaten: ['You won’t catch me doing it again.', 'Uh, no. Don’t even think about it.'],
    ahead: ['Embarrassing performance.', 'Victory. You look like you need a hand.'],
    close: 'You’re crazy if you don’t.',
    respect: 'Nice work, son.',
  },
  Tess: {
    hello: 'Hi, I’m Tess! Good luck. You’ll need most of it.',
    again: 'You came! Right, no holding back. Promise?',
    knocked: 'Bit rough last time, weren’t you? I can do rough.',
    sore: ['I owe you one. I always pay.', 'I practised. A lot. Because of you.'],
    smug: ['Cheer up, last time wasn’t that bad. Was it?', 'I’d go easy on you, but you’d notice.'],
    beaten: ['Mm, I knew you were good. Just not that good.', 'Really? You’ve got to be kidding.'],
    ahead: ['Oh no, sweetie. Was that your big move?', 'Oh, you’re trying your best. That’s adorable.', 'I saw this coming.'],
    close: 'Mm, you’re persistent. I like that.',
    respect: 'You’re not just good. You’re dangerously good.',
  },
  Idris: {
    hello: 'Idris. A pleasure. Do try to stay in sight.',
    again: 'I dislike loose ends. Shall we?',
    knocked: 'I had the bodywork redone. Let’s not repeat it.',
    sore: ['I don’t often lose. I’m told it builds character.', 'I collect rare things. Last time isn’t one I’ll keep.'],
    smug: ['We both know the way this goes. After me.', 'Persistent. I do value that.'],
    beaten: ['That can’t possibly be the right answer…', 'Don’t waste my time with nonsense.'],
    ahead: ['You’ve made great progress. Just keep it up!', 'Is this to impress me? Ah, well…', 'That is the correct conclusion. Obviously.'],
    close: 'I don’t think I really agree…',
    respect: 'Ah, you’re a true genius!',
  },
  Dax: {
    hello: 'Dax! Big engine, big mouth. You’ll love me.',
    again: 'Ladies and gentlemen, the rematch! Try to look nervous.',
    knocked: 'You bent my car! Do you know how much car that is?',
    sore: ['Last time they cheered for you. I’ve had a word with them.', 'Somebody beat me last time. I forget who. Was it you?'],
    smug: ['They’re still talking about last time. Well, I am.', 'Want an autograph before or after?'],
    beaten: ['What a snoozefest.', 'Well, that’s unfortunate.'],
    ahead: ['That is what we call some weak sauce. Boo!', 'Come on, do something!', 'How embarrassing.'],
    close: 'Ladies and gentlemen, are you not entertained?',
    respect: 'And that’s why I love my job.',
  },
  Yuki: {
    hello: 'Yuki. I’ll be off the line before you finish reading this.',
    again: 'I’ve been counting the tenths since last time. Ready?',
    knocked: 'You cost me three tenths with that bump. I counted.',
    sore: ['I found two tenths. I think they were yours.', 'I’ve run that race in my head forty times. I win now.'],
    smug: ['I know exactly how much faster you need to be.', 'How are your reactions? Mine are fine, thanks.'],
    beaten: ['What? No! Are you crazy!?', 'Ahah, is this a joke, or…?'],
    ahead: ['Hey, you’re here just in time!', 'Ah, geez. Did you miss me?', 'You’re not even worth my time!'],
    close: 'No way. I’ll catch you later, OK?',
    respect: 'Um, you have the wrong idea…',
  },
  Sol: {
    hello: 'I’m Sol! I only know one speed, hope you like it.',
    again: 'There you are! I’ve been waiting for this.',
    knocked: 'That tap last time? Cute. My turn.',
    sore: ['You took my good mood last time. I want it back.', 'No plan, no brakes, no hard feelings.'],
    smug: ['You look tense. Is it me? It’s me.', 'Stay close this time, it’s lonely up there.'],
    beaten: ['Nah! Ha ha! No way!', 'Huh? Not for me. Later!'],
    ahead: ['Woo! New high score!', 'Bye! See ya! Adios!'],
    close: 'Not happening. Let’s go!',
    respect: 'Wow! Okay! Great!',
  },
};

/** Everything somebody says out loud. */
export const spoken = ({ beaten, ahead, close, respect }: Voice): string[] => [...beaten, ...ahead, close, respect];
/** Where the recording of a line is. */
export const clipOf = (name: string, line: string): string => `voices/${name.toLowerCase()}/${line.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.m4a`;
