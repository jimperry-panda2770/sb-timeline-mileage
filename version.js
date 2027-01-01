// The ONE file to change for every update: raise "version" and add a note at the TOP of the list. "main" is the one line people see first.
// People see the newest note when an update is ready, and the whole list under More, then What's new.
self.APP = {
  id: 'timeline-mileage',
  name: 'Timeline Mileage',
  version: '18.5.1',
  url: 'https://jimperry-panda2770.github.io/sb-timeline-mileage/',
  // The address that receives feedback. It adds feedback and votes, and gives back only the ideas chosen for the voting list.
  inbox: 'https://script.google.com/macros/s/AKfycbxWFeZYZ_jLXmRfDBljal0DpfrA0Yle0DkfC4VlBH9cVe7kCep90bylw1IdiAhgvQhCvg/exec',
  // The page that lists all the apps. The menu and About this app link to it.
  more: 'https://jimperry-panda2770.github.io/app-list/',
  qr: 'qr.svg',
  notes: [
    { version: '18.5.1', date: 'January 1, 2027', main: 'A clearer walkthrough.', items: [
      'Show me around has one step on each screen. Back and Next always stay in the same place, and an X closes it.',
      'You can have each step read aloud, and send feedback from any step.'
    ] },
    { version: '18.5.0', date: 'January 1, 2027', main: 'Type a month to find its trips.', items: [
      'In the search on Trips, type December, Dec or December 2026 to see that month.',
      'If nothing matches in the list you’re in, the app says so. Tap All to look through every trip.'
    ] },
    { version: '18.4.0', date: 'January 1, 2027', main: 'Your phone’s Back button works, and Feedback is on every screen.', items: [
      'Your phone’s Back button closes what’s open or goes back a screen. On Home, press it twice to leave the app.',
      'If you typed something that isn’t saved yet, Back asks before it’s lost.',
      'Feedback is on every screen and window, also in the walkthrough and setup. You can send another without starting over.',
      'Feedback can include a picture of the screen. It goes only if you tick its box, and tapping it shows all of it first. Places, customers, dates, miles and money are covered.',
      'Feedback can say which screen and look you were using. You see it first, and can untick it.',
      'Light or dark now has the choices System, Light and Dark. System matches your phone, as before.'
    ] },
    { version: '18.3.1', date: 'December 31, 2026', main: 'Reports work on a phone with the preview open.', items: [
      'On a phone, Preview the rows and the other tables scroll by themselves now. The page stays in place, and the menu at the bottom keeps working.',
      'If the app can’t open your data, the Reload button works.',
      'Backups made in the app’s first days can be brought back.',
      'The largest words fit better on phones, and Feedback and Colors and text no longer slide sideways.'
    ] },
    { version: '18.3.0', date: 'December 30, 2026', main: 'Vote on what comes next.', items: [
      'Vote on ideas, under More: give a thumbs up or a thumbs down to ideas for the app. You have only a few thumbs up, so pick the ones you want most.',
      'The same screen shows what’s planned and what’s already here. The list can change every Sunday.',
      'Votes send your thumbs and a random number for your phone, so each phone counts once. No name or email.'
    ] },
    { version: '18.2.0', date: 'December 29, 2026', main: 'Feedback has a plain Comment choice.', items: [
      'Under Feedback, choose Comment when it isn’t an idea, a problem or a question.'
    ] },
    { version: '18.1.1', date: 'December 29, 2026', main: 'Clearer about what feedback sends.', items: [
      'The feedback screen and Help now say that feedback includes a random number for your phone. It always did, and it isn’t your name or email.'
    ] },
    { version: '18.1.0', date: 'December 26, 2026', main: 'A clear message shows while the app is saving, and when it’s done.', items: [
      'Approving, excluding and changing settings now always say when they’re finished.',
      'Reports, backups and recalculating show a message until they’re done, so an extra tap can’t do anything by mistake.'
    ] },
    { version: '18.0.2', date: 'December 26, 2026', main: 'Our other apps are easier to find.', items: [
      'More of our apps is now its own choice in the menu. It opens the list of all our apps.',
      'Credits is now called About this app. It still shows who made it.'
    ] },
    { version: '18.0.1', date: 'December 26, 2026', main: 'A clearer read aloud button.', items: [
      'The read aloud button is now a letter A with sound waves, so it doesn\u2019t look like a volume switch.'
    ] },
    { version: '18.0.0', date: 'December 26, 2026', main: 'Shorter screens, six themes, search and star ratings.', items: [
      'Settings is a short list now. Each setting opens on its own screen.',
      'Home, Places and Reports are shorter, with the details one tap away.',
      'Search your places and past reports. Searches follow along as you type.',
      'Six color themes, including Fantastic, in light and dark, plus four text sizes and high contrast.',
      'Send feedback and a 1 to 5 star rating from the speech bubble at the top. No account, name or email needed.',
      'Help has a search box that looks through every instruction, and shows the version at the top.',
      'The speaker button reads any screen aloud.',
      'A new More menu has Settings, Help, sharing, What’s new and Credits.',
      'Updates now wait for you. A message shows your version, the new one and the main change.'
    ] },
    { version: '17.0.0', date: 'December 23, 2026', main: 'Help on every screen and a setup wizard.', items: [
      'Help for each screen, a quick walkthrough and a setup wizard.',
      'An optional question to confirm on each trip, for employers who only pay for certain ones.',
      'Bigger buttons and text, stronger contrast, and better support for keyboards and screen readers.'
    ] }
  ]
};
