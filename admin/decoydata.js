// Suchbegriffe für die Standardliste (Spielmodus Bluff, „Fremdsongs“).
// Zwei Sorten, gemischt: bekannte Hits (gezielte Suche, erster Treffer) und
// zufällige unbekannte Songs (Suche nach Genre + Jahr, zufällige Treffer),
// damit man an einem unbekannten Song nicht erkennt, ob er von der Liste ist.
// Die Admin-Seite sucht sie langsam einzeln bei Spotify (Kontingent schonen)
// und kopiert zusätzlich die Songs der Testkonten.
const DECOY_HITS = [
  // Schlager / Volksmusik / Party
  "Verdammt ich lieb dich Matthias Reim", "Ein Stern DJ Ötzi Nik P.", "Griechischer Wein Udo Jürgens", "Aber bitte mit Sahne Udo Jürgens",
  "Wahnsinn Wolfgang Petry", "Biene Maja Karel Gott", "Marmor Stein und Eisen bricht Drafi Deutscher", "Fiesta Mexicana Rex Gildo",
  "Joana Roland Kaiser", "Sierra Madre Schürzenjäger", "Layla DJ Robin Schürze", "Komm hol das Lasso raus Malle",
  "Cordula Grün Josh.", "Hulapalu Andreas Gabalier", "Sweet Caroline Neil Diamond", "Tausendmal du Münchener Freiheit",
  // Deutschpop / NDW / Liedermacher
  "Da Da Da Trio", "Der Kommissar Falco", "Rock Me Amadeus Falco", "Männer Herbert Grönemeyer", "Bochum Herbert Grönemeyer",
  "Sonderzug nach Pankow Udo Lindenberg", "Über den Wolken Reinhard Mey", "Alles nur geklaut Die Prinzen", "Küssen verboten Die Prinzen",
  "Symphonie Silbermond", "Durch die Nacht Silbermond", "Lieblingsmensch Namika", "Chöre Mark Forster", "80 Millionen Max Giesinger",
  "Applaus Applaus Sportfreunde Stiller", "Schrei nach Liebe Die Ärzte", "Westerland Die Ärzte", "Bonnie & Clyde Die Toten Hosen",
  "Das Beste Silbermond", "Dein Herz schlägt schneller Juli", "Perfekte Welle Juli", "Ich & Ich Pflaster", "Wenn sie tanzt Max Herre",
  "Leichtes Gepäck Silbermond", "Nur noch kurz die Welt retten Tim Bendzko", "Musik sein Wincent Weiss", "Astronaut Sido Andreas Bourani",
  // Deutschrap
  "Mit dir Freundeskreis", "Die da Die Fantastischen Vier", "Tag am Meer Die Fantastischen Vier", "Augen auf Oomph!",
  "Bausa Was du Liebe nennst", "Apache 207 Roller", "Ohne mein Team Bonez MC", "Palmen aus Plastik RAF Camora",
  "Ein Teil Casper", "Hinterland Casper", "Cro Easy", "Cro Traum", "K.I.Z Hurra die Welt geht unter", "Deichkind Leider geil",
  "Deichkind Remmidemmi", "Haftbefehl Chabos wissen wer der Babo ist", "Shirin David Gib ihm", "Ski Aggu Friesenjung",
  // Metal / Hardrock / Punk
  "Du hast Rammstein", "Engel Rammstein", "Enter Sandman Metallica", "Master of Puppets Metallica", "The Trooper Iron Maiden",
  "Paranoid Black Sabbath", "Chop Suey! System of a Down", "Toxicity System of a Down", "Bring Me to Life Evanescence",
  "In the End Linkin Park", "Numb Linkin Park", "Duality Slipknot", "Painkiller Judas Priest", "Ace of Spades Motörhead",
  "Nothing Else Matters Metallica", "Holy Diver Dio", "Ich will Rammstein", "Basket Case Green Day", "All the Small Things blink-182",
  "Blitzkrieg Bop Ramones", "Sabotage Beastie Boys", "Killing in the Name Rage Against the Machine", "The Kids Aren't Alright The Offspring",
  "Wacken Song Feuerschwanz", "Hey Hey Hey Feuerschwanz", "Sabaton Primo Victoria", "Powerwolf Army of the Night",
  // Rock / Indie / Alternative
  "Hotel California Eagles", "Stairway to Heaven Led Zeppelin", "Born to Run Bruce Springsteen", "Under the Bridge Red Hot Chili Peppers",
  "Californication Red Hot Chili Peppers", "Song 2 Blur", "Bitter Sweet Symphony The Verve", "Mr. Jones Counting Crows",
  "Use Somebody Kings of Leon", "Sex on Fire Kings of Leon", "Take Me Out Franz Ferdinand", "Last Nite The Strokes",
  "Reptilia The Strokes", "Two Weeks Grizzly Bear", "Electric Feel MGMT", "Little Talks Of Monsters and Men", "Holocene Bon Iver",
  "Skinny Love Bon Iver", "Mykonos Fleet Foxes", "The Less I Know the Better Tame Impala", "Let It Happen Tame Impala",
  "505 Arctic Monkeys", "Heat Waves Glass Animals", "Space Song Beach House", "Motion Sickness Phoebe Bridgers",
  "Kyoto Phoebe Bridgers", "Cherry-coloured Funk Cocteau Twins", "Linger The Cranberries", "Black Pearl Jam", "Plush Stone Temple Pilots",
  // Pop (neu und alt)
  "Espresso Sabrina Carpenter", "Good Luck Babe Chappell Roan", "Birds of a Feather Billie Eilish", "Cruel Summer Taylor Swift",
  "Watermelon Sugar Harry Styles", "Physical Dua Lipa", "Bad Romance Lady Gaga", "Firework Katy Perry", "Teenage Dream Katy Perry",
  "Since U Been Gone Kelly Clarkson", "Complicated Avril Lavigne", "Hey There Delilah Plain White T's", "Mr. Saxobeat Alexandra Stan",
  "Dragostea Din Tei O-Zone", "Ketchup Song Las Ketchup", "Freed from Desire Gala", "Blue Eiffel 65 remix", "Tainted Love Soft Cell",
  "Girls Just Want to Have Fun Cyndi Lauper", "Like a Prayer Madonna", "Material Girl Madonna", "Careless Whisper George Michael",
  "Total Eclipse of the Heart Bonnie Tyler", "Wind of Change Scorpions", "Running Up That Hill Kate Bush", "Wuthering Heights Kate Bush",
  "Video Killed the Radio Star The Buggles", "Don't You Want Me The Human League", "Sweet Dreams Eurythmics", "Everybody Wants to Rule the World Tears for Fears",
  // Hip-Hop / R&B international
  "Juicy The Notorious B.I.G.", "California Love 2Pac", "Still D.R.E. Dr. Dre", "Gin and Juice Snoop Dogg", "Ms. Jackson OutKast",
  "No Scrubs TLC", "Waterfalls TLC", "Say My Name Destiny's Child", "Kiss from a Rose Seal", "Pony Ginuwine", "Yeah! Usher",
  "Gold Digger Kanye West", "Stronger Kanye West", "Super Bass Nicki Minaj", "Alright Kendrick Lamar", "Redbone Childish Gambino",
  "This Is America Childish Gambino", "Kill Bill SZA", "Good Days SZA", "Location Khalid", "Thinkin Bout You Frank Ocean", "Pink + White Frank Ocean",
  // Elektronik / Dance / Techno
  "One More Time Daft Punk", "Around the World Daft Punk", "Insomnia Faithless", "Children Robert Miles", "Better Off Alone Alice Deejay",
  "Kernkraft 400 Zombie Nation", "Sonnentanz Klangkarussell", "Atemlos Schiller", "Kalkbrenner Sky and Sand", "Bonobo Kerala",
  "Midnight City M83", "Strobe deadmau5", "Opus Eric Prydz", "Losing It Fisher", "Born Slippy Underworld", "Firestarter The Prodigy",
  "Breathe The Prodigy", "Satisfaction Benny Benassi", "Show Me Love Robin S", "Free Ultra Naté",
  // Latin / Reggae / Weltmusik
  "Gasolina Daddy Yankee", "Bailando Enrique Iglesias", "La Bamba Ritchie Valens", "Livin' la Vida Loca Ricky Martin", "Tití Me Preguntó Bad Bunny",
  "Waka Waka Shakira", "Lambada Kaoma", "One Love Bob Marley", "Could You Be Loved Bob Marley", "Red Red Wine UB40", "Pata Pata Miriam Makeba",
  "Jerusalema Master KG", "Ai Se Eu Te Pego Michel Teló", "Volare Gipsy Kings", "Bella Ciao Goran Bregović",
  // K-Pop / J-Pop / Anime
  "Dynamite BTS", "Butter BTS", "How You Like That BLACKPINK", "Pink Venom BLACKPINK", "Super Shy NewJeans", "Gee Girls' Generation",
  "Idol YOASOBI", "Gurenge LiSA", "Plastic Love Mariya Takeuchi", "Unravel TK from Ling tosite sigure",
  // Country / Folk / Singer-Songwriter
  "Jolene Dolly Parton", "9 to 5 Dolly Parton", "Take Me Home, Country Roads John Denver", "Ring of Fire Johnny Cash", "Hurt Johnny Cash",
  "Before He Cheats Carrie Underwood", "Tennessee Whiskey Chris Stapleton", "Wagon Wheel Darius Rucker", "Fast Car Tracy Chapman",
  "Blowin' in the Wind Bob Dylan", "The Sound of Silence Simon & Garfunkel", "Vienna Billy Joel", "Your Song Elton John",
  "Hallelujah Leonard Cohen", "Mad World Gary Jules", "Ho Hey The Lumineers live", "Budapest George Ezra",
  // Jazz / Soul / Klassik / Swing
  "Fly Me to the Moon Frank Sinatra", "My Way Frank Sinatra", "Feeling Good Nina Simone", "Take Five Dave Brubeck", "So What Miles Davis",
  "At Last Etta James", "Ain't No Mountain High Enough Marvin Gaye", "Lovely Day Bill Withers", "Valerie Amy Winehouse", "Rehab Amy Winehouse",
  "Sing Sing Sing Benny Goodman", "Mack the Knife Bobby Darin", "Für Elise Beethoven", "Clair de Lune Debussy", "Die Moldau Smetana",
  "Bolero Ravel", "O Fortuna Carl Orff", "Ride of the Valkyries Wagner", "Canon in D Pachelbel", "Die Zauberflöte Königin der Nacht",
  // Musical / Film / Kinderlieder / Kurioses
  "Let It Go Idina Menzel", "Circle of Life Elton John", "Bare Necessities Dschungelbuch", "Under the Sea Arielle", "Mamma Mia Musical Cast",
  "Defying Gravity Wicked", "This Is Me The Greatest Showman", "My Heart Will Go On Celine Dion", "Gonna Fly Now Rocky",
  "Hedwig's Theme John Williams", "He's a Pirate Klaus Badelt", "Time Hans Zimmer", "Pippi Langstrumpf Titellied", "Biene Maja Titellied",
  "Die Schlümpfe Vater Abraham", "Schnappi das kleine Krokodil", "Crazy Frog Axel F", "Chicken Song J.Geils", "Der Ententanz",
  "Ding Dong Song Günther", "Barbie Girl Aqua remix", "Who Let the Dogs Out Baha Men", "The Fox Ylvis", "Nyan Cat",
];

// Genres für die Zufallssuche (Spotify-Suchfilter genre:"…" year:…).
const GENRES = [
  "indie folk", "dream pop", "shoegaze", "bossa nova", "afrobeat", "synthwave", "city pop", "krautrock",
  "neue deutsche welle", "deutschrock", "schlager", "liedermacher", "german indie", "german hip hop", "german pop",
  "turkish pop", "j-pop", "k-indie", "chanson", "fado", "flamenco", "cumbia", "reggaeton", "dancehall",
  "highlife", "bluegrass", "americana", "country", "emo", "post-punk", "math rock", "post-rock",
  "black metal", "power metal", "folk metal", "ska punk", "grunge", "trip hop", "deep house", "minimal techno",
  "drum and bass", "dubstep", "hardstyle", "eurodance", "italo disco", "disco", "funk", "neo soul",
  "gospel", "blues rock", "swing", "bebop", "smooth jazz", "acid jazz", "classical", "opera",
  "soundtrack", "video game music", "a cappella", "polka", "irish folk", "celtic", "mariachi", "tango",
  "bollywood", "mandopop", "afropop", "chillwave", "hyperpop", "bedroom pop", "art pop", "chamber pop",
  "garage rock", "surf rock", "rockabilly", "psychedelic rock", "progressive rock", "glam rock", "new wave",
  "soft rock", "christmas", "singer-songwriter", "pop punk", "metalcore", "hip hop", "r&b", "electropop", "indie pop",
];

// Feste „zufällige“ Reihenfolge (gleich bei jedem Laden, damit der Fortschritt passt).
function seeded(seed) { return () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648); }
const rnd = seeded(20261220);
const RANDOM_QUERIES = Array.from({ length: 150 }, (_, i) => {
  const g = GENRES[i % GENRES.length];
  const year = 1975 + Math.floor(rnd() * 51);
  return { q: `genre:"${g}" year:${year}`, random: true };
});

// Mischung: immer zwei Zufallssuchen, dann ein bekannter Hit.
export const DECOY_QUERIES = [];
for (let r = 0, k = 0; r < RANDOM_QUERIES.length || k < DECOY_HITS.length;) {
  for (let n = 0; n < 2 && r < RANDOM_QUERIES.length; n++) DECOY_QUERIES.push(RANDOM_QUERIES[r++]);
  if (k < DECOY_HITS.length) DECOY_QUERIES.push({ q: DECOY_HITS[k++], random: false });
}
