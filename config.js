/* ==========================================================================
   config.js — TOUT le contenu personnalisable du jeu de piste.
   --------------------------------------------------------------------------
   Pour modifier le parcours, tu n’as besoin d’éditer QUE ce fichier.

   Conseils d’édition :
   - Utilise l’apostrophe typographique ’ dans les textes : aucun risque de
     casser une chaîne JavaScript.
   - Dans les textes longs, « \n\n » crée un nouveau paragraphe et « \n »
     un simple retour à la ligne.
   - Coordonnées GPS : clic droit sur Google Maps > copier « 50.82..., 4.34... »
     (latitude d’abord, longitude ensuite).
   - Les réponses sont comparées sans tenir compte des majuscules, accents,
     espaces superflus, ponctuation ni article initial (le, la, un…).
   - Chemins audio/images : relatifs à index.html (ex. "media/message.mp3").
     Laisse "" pour ne rien utiliser (un son synthétique remplace l’audio).
   ========================================================================== */

window.HUNT_CONFIG = {

  /* ---------- Identité ---------- */
  herName: "Laurine",
  siteTitle: "Le carnet de Laurine",
  siteSubtitle: "Un jeu de piste à Bruxelles",
  footerText: "Fait main pour Laurine · Bruxelles, janvier 2027",

  // Clé de sauvegarde locale. Change-la (ex. "laurine-carnet-v2") pour
  // repartir de zéro sur tous les téléphones qui ont déjà ouvert le site.
  storageKey: "laurine-carnet-v1",

  /* ---------- Calendrier ---------- */
  // Date ET heure exactes de déverrouillage du samedi, au format ISO 8601
  // AVEC le décalage horaire. En janvier, Bruxelles est en UTC+01:00.
  unlockAt: "2027-01-16T08:30:00+01:00",
  timeZone: "Europe/Brussels",

  /* ---------- Mode développeur ---------- */
  // Accès : ajouter ?dev=1 à l’URL, ou 5 tapes rapides sur le titre puis ce PIN.
  dev: {
    pin: "1501",
    tapCount: 5,
    tapWindowMs: 2000
  },

  /* ---------- Radar GPS chaud/froid ---------- */
  gps: {
    defaultRadius: 45,     // mètres : rayon de déblocage si l’étape n’en précise pas
    timeoutMs: 20000,      // délai max d’attente d’une position
    weakAccuracy: 50,      // au-delà de ±50 m, un avertissement « signal faible » s’affiche
    farDistance: 3000,     // distance (m) considérée comme « tout au fond du froid » pour la jauge
    // Paliers de température, du plus proche au plus lointain.
    levels: [
      { max: 100,      label: "Brûlant", color: "#c2412b", message: "Tu y es presque. Lève les yeux, regarde autour de toi !" },
      { max: 250,      label: "Chaud",   color: "#d8703a", message: "Ça chauffe ! Continue comme ça." },
      { max: 600,      label: "Tiède",   color: "#cf9a36", message: "Pas mal… mais il reste un bout de chemin." },
      { max: 1500,     label: "Froid",   color: "#7d9dab", message: "Brr. La destination est encore loin." },
      { max: Infinity, label: "Glacial", color: "#58799a", message: "Glacial ! Tu es très loin du but." }
    ]
  },

  /* ---------- Photos souvenir ---------- */
  photo: {
    maxWidth: 1080,        // largeur maximale après redimensionnement
    quality: 0.78,         // qualité JPEG (0 à 1)
    fileNamePrefix: "carnet-laurine"
  },

  /* ---------- Vendredi : vue Teasing ---------- */
  teasing: {
    kicker: "Vendredi 15 janvier 2027",
    title: "Joyeux anniversaire, Laurine",
    message:
      "Aujourd’hui, c’est ta journée. Profite de chaque minute, de chaque message, de chaque bougie.\n\n" +
      "Mais ton vrai cadeau n’est pas encore là : il t’attend demain matin, quelque part dans Bruxelles. " +
      "Un carnet, cinq pages, et une journée entière rien que pour nous deux.",
    countdownLabel: "Le carnet s’ouvrira dans",
    scratch: {
      kicker: "Première interaction",
      title: "À préparer pour demain",
      instruction: "Gratte la carte avec ton doigt pour découvrir la liste mystère.",
      coverText: "Grattez ici",
      coverSubtext: "avec le bout du doigt",
      // icon : "shoe", "battery", "spark", "scarf" ou "heart"
      items: [
        { icon: "shoe",    text: "Des chaussures confortables : on va beaucoup marcher" },
        { icon: "battery", text: "Ton téléphone chargé à 100 % (le radar en aura besoin)" },
        { icon: "scarf",   text: "Une écharpe bien chaude, janvier ne pardonne pas" },
        { icon: "spark",   text: "Ta curiosité, intacte et prête à tout" }
      ],
      revealedNote: "Rendez-vous demain à 8 h 30. Le premier indice t’attendra ici même."
    }
  },

  /* ---------- Samedi : page d’accueil avant la première étape ---------- */
  welcome: {
    kicker: "Samedi 16 janvier 2027",
    title: "Le carnet s’ouvre",
    text:
      "Bonjour toi. Aujourd’hui, on part en balade entre Saint-Gilles et Ixelles.\n\n" +
      "Chaque page de ce carnet cache une épreuve. Résous-la pour découvrir la suivante. " +
      "Quand il faudra marcher, un radar te dira si tu chauffes ou si tu refroidis.\n\n" +
      "Et à la fin de chaque étape, prends une photo : elles formeront ton carnet souvenir.",
    tips: [
      "Autorise la localisation quand ton téléphone te le demande.",
      "Sur iPhone, désactive le mode silencieux pour entendre les sons.",
      "Si le GPS se perd, un code de secours est toujours caché quelque part."
    ],
    startLabel: "Ouvrir la première page"
  },

  /* ---------- Textes d’interface du carnet ---------- */
  ui: {
    mapTitle: "Ta journée sur la carte",
    stickerBoardTitle: "Ta page de stickers",
    stickerHint: "Fais glisser ton nouveau sticker où tu veux sur la page.",
    stickerEmpty: "Chaque étape réussie t’offrira un sticker à coller ici.",
    developHint: "Ton Polaroïd est encore tout pâle… Secoue ton téléphone pour le développer !",
    developButton: "Secouer pour développer",
    developTap: "ou tapote la photo du bout du doigt",
    challengeCounter: "Épreuve"
  },

  /* ---------- Carte illustrée ----------
     La carte se dessine toute seule à partir des coordonnées GPS des étapes.
     start  : point de départ (les étapes sans GPS y sont rattachées)
     decor  : étangs et parcs dessinés en fond (r = rayon approximatif en mètres)
  ------------------------------------------------------------------------ */
  map: {
    title: "Saint-Gilles · Ixelles",
    start: { lat: 50.82560, lng: 4.34360, label: "Départ", num: "D" },
    decor: [
      { type: "water", lat: 50.82820, lng: 4.37170, r: 90, label: "" },
      { type: "water", lat: 50.82480, lng: 4.37390, r: 80, label: "Étangs" },
      { type: "park",  lat: 50.81880, lng: 4.37380, r: 150, label: "La Cambre" },
      { type: "park",  lat: 50.82050, lng: 4.34620, r: 110, label: "" }
    ]
  },

  /* ---------- Les étapes du samedi ----------
     Chaque étape :
       id               identifiant unique (sert aussi au nom des photos)
       kicker, title    sur-titre et titre de la page
       intro            texte affiché au début de l’étape
       image            image facultative affichée sous l’intro ("" = aucune)
       sticker          sticker gagné à la fin de l’étape :
                          cup | lock | vase | teapot | heart | star | brush
       mapLabel         nom affiché sur la carte une fois le lieu atteint
       gps              null, ou un objet de guidage radar :
                          placeName        nom du lieu (affiché seulement si revealPlaceName = true)
                          revealPlaceName  true/false
                          lat, lng         coordonnées de la cible
                          radius           rayon de déblocage en mètres
                          hint             phrase d’orientation sous le radar
                          rescueCode       code de secours manuel (en cas de dérive GPS)
                          arrivalText      message affiché à l’arrivée
       challenge        null, UNE épreuve, ou une LISTE d’épreuves jouées dans l’ordre.
                        Types disponibles :
                          riddle   énigme texte (+ lecteur audio facultatif)
                          lock     cadenas à molettes
                          puzzle   puzzle 3×3
                          cipher   message chiffré (César)
                          ink      encre invisible à révéler en frottant
                          color    mission photo : trouver une couleur
                          drawing  dessin libre au doigt
                          decoder  calque troué à faire glisser sur une grille
                          stars    constellation à relier
                          morse    message en morse (sons + flashs)
                        Chaque épreuve accepte « hints » : indices progressifs.
       success          { title, text } affichés une fois l’étape réussie
       polaroidCaption  légende du Polaroïd de l’étape
     La DERNIÈRE étape ouvre directement la page finale après ses épreuves.
  ------------------------------------------------------------------------ */
  steps: [

    /* ---- Étape 1 : Départ au chaud (énigme audio + encre invisible) ---- */
    {
      id: "depart",
      kicker: "Étape 1 · Départ au chaud",
      title: "Le premier mot",
      intro:
        "Avant d’affronter le froid de janvier, une petite énigme au chaud, sous la couette ou devant ton café. " +
        "Écoute d’abord le message, puis réponds.",
      image: "",
      sticker: "cup",
      mapLabel: "Départ",
      gps: null,
      challenge: [
        {
          type: "riddle",
          audio: {
            src: "",                              // ex. "media/message.mp3" ; vide = mélodie synthétique
            label: "Écouter le message",
            note: "Monte le son (et sur iPhone, désactive le mode silencieux)."
          },
          prompt:
            "Notre tout premier rendez-vous s’est terminé autour de deux tasses fumantes, " +
            "un soir de pluie. Qu’y avait-il dedans ?",
          placeholder: "Ta réponse…",
          answers: ["chocolat chaud", "chocolat", "chocolats chauds"],
          hints: []
        },
        {
          type: "ink",
          prompt:
            "Cette page semble blanche… mais quelqu’un y a écrit au jus de citron. " +
            "Frotte doucement le papier du bout du doigt pour le réchauffer.",
          // Le message caché (les \n forcent un retour à la ligne)
          text: "Mets ton écharpe.\nRendez-vous sur une place pavée,\nau pied d’une grande église.\nLe radar fera le reste.",
          continueLabel: "J’ai compris, on y va"
        }
      ],
      success: {
        title: "Exactement.",
        text:
          "Tu t’en souviens aussi bien que moi.\n\n" +
          "Enfile tes chaussures confortables et ton écharpe : la suite se passe dehors. " +
          "Prochaine page : une place pavée de Saint-Gilles. Le radar te guidera."
      },
      polaroidCaption: "Le départ, encore au chaud"
    },

    /* ---- Étape 2 : Trajet et observation (radar + mission couleur + cadenas) ---- */
    {
      id: "parvis",
      kicker: "Étape 2 · Trajet et observation",
      title: "Le cadenas du Parvis",
      intro:
        "Sors, et laisse-toi guider. Le radar ne te dira pas où aller, seulement si tu chauffes ou si tu refroidis. " +
        "Indice : on y trouve une grande église, des terrasses et le marché du dimanche.",
      image: "",
      sticker: "lock",
      mapLabel: "Le Parvis",
      gps: {
        placeName: "Parvis de Saint-Gilles",
        revealPlaceName: false,
        lat: 50.82808,
        lng: 4.34552,
        radius: 45,
        hint: "Cherche une grande place pavée au pied d’une église.",
        rescueCode: "PARVIS",
        arrivalText: "Te voilà sur le Parvis de Saint-Gilles ! Deux épreuves t’attendent ici."
      },
      challenge: [
        {
          type: "color",
          prompt:
            "Prouve-moi que tu ouvres grand les yeux : photographie quelque chose de la couleur de ce carnet. " +
            "Une brique, une porte, un pot de fleurs, une écharpe…",
          targetColor: "#c4673f",   // couleur à trouver
          colorName: "terracotta",
          tolerance: 24,            // tolérance de couleur (plus grand = plus facile)
          minShare: 0.05,           // part minimale de l’image (5 %)
          skipAfter: 3,             // après 3 essais ratés, un bouton permet de passer
          photoCaption: "Chasse au terracotta"
        },
        {
          type: "lock",
          // Jeu de caractères des molettes : "0123456789" ou "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
          charset: "0123456789",
          combination: "1501",
          prompt:
            "Observe bien : la combinaison est une date que tu connais par cœur. " +
            "Les deux premiers chiffres sont le jour où tout a commencé pour toi, les deux derniers le mois.",
          hints: []
        }
      ],
      success: {
        title: "Clic ! Le cadenas cède.",
        text:
          "Le 15 janvier, évidemment.\n\n" +
          "Prochaine page : on monte vers le Châtelain. Une activité créative t’y attend… " +
          "mais je ne te dis pas laquelle. Rallume le radar."
      },
      polaroidCaption: "Sur le Parvis, cadenas ouvert"
    },

    /* ---- Étape 3 : Activité créative surprise (radar + puzzle + dessin) ---- */
    {
      id: "atelier",
      kicker: "Étape 3 · Activité créative surprise",
      title: "Le puzzle de l’atelier",
      intro:
        "Direction le quartier du Châtelain, ses petites rues et ses vitrines. " +
        "Une fois sur place, un puzzle te révélera ce que j’ai réservé.",
      image: "",
      sticker: "vase",
      mapLabel: "L’atelier",
      gps: {
        placeName: "Atelier Terre & Tasses (Châtelain)",
        revealPlaceName: false,
        lat: 50.82245,
        lng: 4.36030,
        radius: 45,
        hint: "Monte vers une petite place d’Ixelles bordée de cafés.",
        rescueCode: "ARGILE",
        arrivalText: "Tu y es ! Reconstitue l’illustration pour découvrir l’activité."
      },
      challenge: [
        {
          type: "puzzle",
          prompt:
            "Touche deux tuiles pour les échanger (ou fais-en glisser une sur l’autre). " +
            "Reconstitue l’illustration pour découvrir la surprise.",
          // Image facultative (carrée de préférence). Vide = illustration SVG générée.
          imageSrc: "",
          illustration: {
            title: "Terre & Tasses",
            subtitle: "atelier céramique"
          },
          revealTitle: "Atelier céramique, 11 h 00",
          revealText:
            "Deux places réservées chez « Terre & Tasses ». Tu vas façonner et peindre ta propre tasse. " +
            "Elle sera cuite au four et prête dans trois semaines. Présente-toi à l’accueil au nom de Laurine.",
          hints: []
        },
        {
          type: "drawing",
          prompt:
            "Avant de toucher l’argile, dessine ici la tasse dont tu rêves. " +
            "Dans trois semaines, on comparera avec la vraie !",
          caption: "Ma future tasse, imaginée",
          colors: ["#2b2a28", "#c4673f", "#8fa58a", "#d39b3a", "#5d7f99"],
          saveLabel: "Ranger le dessin dans le carnet",
          skipLabel: "Passer cette page"
        }
      ],
      success: {
        title: "Les mains dans l’argile",
        text:
          "Profite de l’atelier. Quand ta tasse sera prête pour la cuisson, rouvre le carnet.\n\n" +
          "Prochaine page : une pause goûter bien méritée, du côté des étangs."
      },
      polaroidCaption: "Les mains pleines d’argile"
    },

    /* ---- Étape 4 : Pause goûter (radar + calque décodeur + chiffre de César) ---- */
    {
      id: "gouter",
      kicker: "Étape 4 · Pause goûter au chaud",
      title: "Le message codé du salon de thé",
      intro:
        "Descends vers les étangs d’Ixelles. Un salon de thé t’attend, mais il faudra donner un mot de passe au comptoir.",
      image: "",
      sticker: "teapot",
      mapLabel: "Le salon de thé",
      gps: {
        placeName: "Salon de thé La Théière Bleue (Étangs d’Ixelles)",
        revealPlaceName: false,
        lat: 50.82640,
        lng: 4.37230,
        radius: 45,
        hint: "Cherche de l’eau, des arbres et des canards.",
        rescueCode: "THEIERE",
        arrivalText: "Tu es arrivée au salon de thé. Un calque et un message codé t’attendent."
      },
      challenge: [
        {
          type: "decoder",
          prompt:
            "Fais glisser le calque troué sur la grille de lettres. " +
            "Dans la bonne position, les trous laissent apparaître un nom.",
          word: "CESAR",
          cols: 8,                 // taille de la grille
          rows: 7,
          overlay: [4, 4],         // taille du calque (colonnes, lignes)
          // Trous du calque [colonne, ligne], lus de gauche à droite puis de haut en bas
          holes: [[0, 0], [2, 0], [1, 1], [3, 2], [0, 3]],
          solution: [3, 2],        // position du calque qui révèle le mot
          revealText: "Le calque murmure : CÉSAR. Garde ce nom en tête, il t’aidera à lire le message suivant."
        },
        {
          type: "cipher",
          prompt:
            "Le salon de thé t’a laissé ce message. Déchiffre-le : c’est le mot de passe à donner au comptoir.",
          // Le texte chiffré est calculé automatiquement (décalage de César).
          plainText: "MADELEINE",
          shift: 3,
          answers: ["madeleine", "madeleines"],
          placeholder: "Le mot de passe…",
          hints: [
            "Le calque t’a soufflé le nom d’un empereur romain : c’est son code secret.",
            "Chaque lettre a avancé de trois pas dans l’alphabet. Recule-les : D devient A, E devient B…",
            "Le mot commence par M, A, D. C’est un petit gâteau en forme de coquillage."
          ]
        }
      ],
      success: {
        title: "Une madeleine, et un thé fumant",
        text:
          "Donne le mot de passe au comptoir et installe-toi : le goûter est déjà réglé.\n\n" +
          "Quand la nuit tombera, rallume le radar pour la dernière page."
      },
      polaroidCaption: "Pause thé et madeleines"
    },

    /* ---- Étape 5 : Point final du soir (radar + constellation + morse → page finale) ---- */
    {
      id: "diner",
      kicker: "Étape 5 · Point final du soir",
      title: "La dernière page",
      intro:
        "La nuit tombe tôt en janvier. Une dernière marche, et le carnet se refermera sur une jolie surprise.",
      image: "",
      sticker: "heart",
      mapLabel: "Le dîner",
      gps: {
        placeName: "Restaurant surprise (Place Brugmann)",
        revealPlaceName: false,
        lat: 50.81660,
        lng: 4.35480,
        radius: 45,
        hint: "Repars vers l’ouest, une place élégante entre Ixelles et Uccle.",
        rescueCode: "BOUGIE",
        arrivalText: "Tu es arrivée. Avant de pousser la porte, lève les yeux vers le ciel."
      },
      challenge: [
        {
          type: "stars",
          prompt: "Relie les étoiles dans l’ordre, du bout du doigt, sans te presser.",
          // Points en pourcentage (x, y) de 0 à 100, dans l’ordre à relier.
          points: [[50, 30], [62, 18], [78, 16], [88, 28], [86, 46], [50, 82], [14, 46], [12, 28], [22, 16], [38, 18]],
          closed: true,
          revealTitle: "Une constellation en forme de cœur",
          revealText: "Il reste un tout dernier mot de passe. Il va falloir l’écouter… et le regarder."
        },
        {
          type: "morse",
          prompt:
            "Le restaurant t’envoie un message en morse : des bips courts et longs, et l’écran qui clignote. " +
            "Décode-le avec l’alphabet ci-dessous, puis donne le mot au serveur.",
          word: "BISOU",
          answers: ["bisou", "bisous"],
          unit: 0.17,              // durée d’un « point » en secondes (plus grand = plus lent)
          placeholder: "Le mot décodé…",
          hints: [
            "Le mot fait 5 lettres.",
            "Il commence par B (−···) et finit par U (··−).",
            "C’est ce que tu vas recevoir en entrant."
          ]
        }
      ],
      success: null,
      polaroidCaption: "Le dîner surprise"
    }
  ],

  /* ---------- Page finale ---------- */
  finale: {
    kicker: "Samedi soir · fin du carnet",
    title: "Joyeux anniversaire, mon amour",
    seal: {
      hint: "Garde le doigt appuyé sur le cachet de cire pour ouvrir la lettre.",
      monogram: "L"
    },
    message:
      "Tu as traversé Bruxelles, ouvert un cadenas, reconstitué un puzzle, déchiffré un code et façonné une tasse. " +
      "Tout ça pour arriver ici, à cette table.\n\n" +
      "Merci d’être exactement qui tu es. Merci pour les rires, les chocolats chauds et toutes les pages qu’il nous reste à écrire.\n\n" +
      "Bon anniversaire, Laurine.",
    signature: "Avec tout mon amour",
    cake: {
      title: "Souffle tes bougies",
      intro: "Le micro de ton téléphone t’écoute : souffle fort vers le bas de l’écran.",
      candles: 5,
      startLabel: "Allumer les bougies",
      fallbackLabel: "Pas de micro ? Touche les flammes une par une",
      wish: "Fais un vœu… et garde-le secret.",
      sticker: "star"
    },
    photoPrompt: "Une dernière photo, pour clore la journée",
    photoCaption: "Le mot de la fin",
    galleryTitle: "Ton carnet Polaroïd",
    exportLabel: "Télécharger la planche souvenir",
    sheetTitle: "Le carnet de Laurine",
    sheetSubtitle: "Bruxelles · samedi 16 janvier 2027"
  }
};
