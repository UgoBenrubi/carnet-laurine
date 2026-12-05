/* ==========================================================================
   config.js — TOUT le contenu personnalisable du jeu de piste.
   --------------------------------------------------------------------------
   Pour modifier le parcours, tu n’as besoin d’éditer QUE ce fichier.

   Conseils d’édition :
   - Utilise l’apostrophe typographique ’ dans les textes : aucun risque de
     casser une chaîne JavaScript.
   - Dans les textes longs, « \n\n » crée un nouveau paragraphe et « \n »
     un simple retour à la ligne.
   - Coordonnées GPS : dans Google Maps, clic droit sur le lieu exact
     > cliquer sur « 50.83…, 4.35… » pour copier (latitude, longitude).
     Les lignes marquées « À VÉRIFIER » sont des estimations à remplacer.
   - Les réponses sont comparées sans tenir compte des majuscules, accents,
     espaces superflus, ponctuation ni article initial (le, la, les, un…).
   ========================================================================== */

window.HUNT_CONFIG = {

  /* ---------- Identité ---------- */
  herName: "Laurine",
  nickname: "Poulette",
  siteTitle: "Le carnet de Laurine",
  siteSubtitle: "",                       // vide = pas de sous-titre
  footerText: "Fait main pour Laurine · Bruxelles, janvier 2027",

  // Clé de sauvegarde locale. Change-la (ex. "laurine-carnet-v3") pour
  // repartir de zéro sur tous les téléphones qui ont déjà ouvert le site.
  storageKey: "laurine-carnet-v2",

  /* ---------- Calendrier ---------- */
  // Date ET heure exactes d’ouverture du samedi (Bruxelles = UTC+01:00 en janvier).
  unlockAt: "2027-01-16T09:00:00+01:00",
  timeZone: "Europe/Brussels",

  /* ---------- Mode développeur ---------- */
  // Accès : ajouter ?dev=1 à l’URL, ou 5 tapes rapides sur le titre puis ce PIN.
  // Les codes de secours de chaque étape sont listés dans ce panneau.
  dev: {
    pin: "7319",                          // CHANGE-LE : un code qu’elle ne devinera pas
    tapCount: 5,
    tapWindowMs: 2000
  },

  /* ---------- Radar GPS chaud/froid ---------- */
  gps: {
    defaultRadius: 45,     // mètres : rayon de déblocage si l’étape n’en précise pas
    timeoutMs: 20000,
    weakAccuracy: 50,      // au-delà de ±50 m, avertissement « signal faible »
    farDistance: 4000,     // distance considérée comme « tout au fond du froid »
    levels: [
      { max: 100,      label: "Brûlant", color: "#d9604a", message: "Tu y es presque. Lève les yeux, regarde autour de toi !" },
      { max: 300,      label: "Chaud",   color: "#e88d5f", message: "Ça chauffe ! Continue comme ça." },
      { max: 800,      label: "Tiède",   color: "#e2b45e", message: "Pas mal… mais il reste un bout de chemin." },
      { max: 2000,     label: "Froid",   color: "#8fb3c4", message: "Brr. La destination est encore loin : regarde l’itinéraire." },
      { max: Infinity, label: "Glacial", color: "#7096b0", message: "Glacial ! Un petit trajet en transports s’impose." }
    ]
  },

  /* ---------- Itinéraire en transports ----------
     Chaque étape GPS peut afficher une carte « Comment y aller ».
     Le bouton ouvre Plans (iPhone) ou Google Maps avec l’itinéraire en
     transports en commun depuis sa position. Il dévoile la destination :
     une confirmation est demandée avant de l’ouvrir. */
  transit: {
    title: "Comment y aller",
    buttonLabel: "Voir l’itinéraire en transports",
    confirmText: "L’itinéraire va dévoiler la destination exacte. On l’ouvre quand même ?"
  },

  /* ---------- Photos souvenir ---------- */
  photo: {
    maxWidth: 1080,
    quality: 0.78,
    fileNamePrefix: "carnet-poulette",
    developMode: "tap"     // "tap" = tapoter pour développer ; "shake" = secouer OU tapoter
  },

  /* ---------- Galerie secrète (vendredi) ----------
     Vos photos ne sont JAMAIS publiées en clair sur GitHub : elles sont
     chiffrées avec l’outil « outils/chiffrer-photos.html » (voir le guide).
     La clé n’existe que dans le lien du QR code (après le #) : sans ce lien,
     le fichier publié est illisible. Laisser file vide pour désactiver. */
  secretGallery: {
    file: "photos/souvenirs.bin",
    title: "Quelques souvenirs avant demain",
    intro: "Fais défiler : il y en a quelques-uns qu’on n’a jamais revus depuis."
  },

  /* ---------- Vendredi : vue Teasing ---------- */
  teasing: {
    kicker: "Vendredi 15 janvier 2027",
    title: "Joyeux anniversaire, Poulette",
    message:
      "27 ans aujourd’hui. Profite de chaque minute, de chaque message, de chaque gâteau.\n\n" +
      "Mais ton vrai cadeau n’est pas encore là : il t’attend demain matin, quelque part dans Bruxelles. " +
      "Un carnet, cinq pages, et une journée entière de vadrouille à deux.",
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
        { icon: "scarf",   text: "Ton écharpe, janvier ne pardonne pas" },
        { icon: "heart",   text: "Ta banane, pour garder les mains libres" }
      ],
      revealedNote: "Rendez-vous demain à 9 h. Le premier indice t’attendra ici même."
    }
  },

  /* ---------- Samedi : page d’accueil ---------- */
  welcome: {
    kicker: "Samedi 16 janvier 2027",
    title: "Coucou Poulette !",
    text:
      "Aujourd’hui, c’est la journée de vadrouille.\n\n" +
      "Chaque page de ce carnet cache une épreuve : résous-la pour découvrir la suivante. " +
      "Pour te déplacer, un radar te dit si tu chauffes ou si tu refroidis, et un itinéraire en transports t’attend si c’est loin.\n\n" +
      "À chaque étape, prends des photos : elles formeront ton carnet souvenir.",
    tips: [
      "Autorise la localisation quand ton téléphone te le demande.",
      "Désactive le mode silencieux pour entendre les sons du carnet.",
      "Si le GPS se perd, demande-moi le code de secours."
    ],
    startLabel: "Ouvrir la première page"
  },

  /* ---------- Textes d’interface du carnet ---------- */
  ui: {
    mapTitle: "Ta journée sur la carte",
    stickerBoardTitle: "Ta page de stickers",
    stickerHint: "Fais glisser tes nouveaux stickers où tu veux sur la page.",
    stickerEmpty: "Chaque étape réussie t’offrira des stickers à coller ici.",
    developHint: "Ton Polaroïd est encore tout pâle… Tapote-le pour le développer !",
    developButton: "Secouer pour développer",
    developTap: "Tapote la photo du bout du doigt",
    challengeCounter: "Épreuve",
    morePhotos: "Ajouter une autre photo"
  },

  /* ---------- Vraie carte de Bruxelles ----------
     Fond de carte OpenStreetMap (style CARTO Voyager), teinté pastel.
     Les lieux s’ajoutent au fil de la journée. Sans connexion, une carte
     illustrée de secours s’affiche. */
  map: {
    title: "Bruxelles",
    tiles: "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png",
    subdomains: ["a", "b", "c", "d"],
    attribution: "© OpenStreetMap · © CARTO",
    // Départ : 13 rue du Grand-Duc, 1040 Etterbeek — À VÉRIFIER (position estimée)
    start: { lat: 50.83010, lng: 4.38770, label: "Maison", num: "D" },
    decor: []
  },

  /* ---------- Les étapes du samedi ----------
     Chaque étape :
       id, kicker, title, intro, image (facultative)
       stickers         liste des stickers gagnés à la fin de l’étape :
                          cup lock vase teapot heart star brush
                          triskel house croissant balloon mountain ferris pasta
       mapLabel         nom affiché sur la carte une fois le lieu atteint
       gps              null, ou { placeName, revealPlaceName, lat, lng, radius,
                          hint, rescueCode, arrivalText, transitNote }
                          transitNote : texte libre « Comment y aller »
       challenge        une épreuve ou une LISTE d’épreuves jouées dans l’ordre
                        riddle | lock | puzzle | cipher | ink | color | drawing
                        | decoder | stars | morse   (+ « hints » facultatifs)
       success          { title, text } (null sur la dernière étape)
       polaroidCaption  légende des photos de l’étape
  ------------------------------------------------------------------------ */
  steps: [

    /* ---- Étape 1 : Départ à la maison (énigme du Rallye + encre invisible) ---- */
    {
      id: "depart",
      kicker: "Étape 1 · Départ au chaud",
      title: "Le premier mot",
      intro:
        "Avant d’affronter le froid de janvier, une petite énigme au chaud. " +
        "Écoute d’abord le message, puis réponds.",
      image: "",
      stickers: ["triskel", "house"],
      mapLabel: "Maison",
      gps: null,
      challenge: [
        {
          type: "riddle",
          audio: {
            src: "",                              // ex. "media/message.mp3" ; vide = mélodie synthétique
            label: "Écouter le message",
            note: "Monte le son (et désactive le mode silencieux)."
          },
          prompt: "Quel était le thème du Rallye qu’on a presque gagné ?",
          placeholder: "Ta réponse…",
          answers: [
            "les celtes", "celtes", "celte", "celtique", "celtiques",
            "les celtiques", "theme celte", "gaulois", "les gaulois"
          ],
          hints: [
            "Souviens-toi de Marchin…",
            "Un peuple ancien, des druides et des triskèles.",
            "Ça commence par « Cel »."
          ]
        },
        {
          type: "ink",
          prompt:
            "Cette page semble blanche… mais quelqu’un y a écrit au jus de citron. " +
            "Frotte doucement le papier du bout du doigt pour le réchauffer.",
          text: "Enfile tes guêtres\net ton bonnet,\non va se régaler !",
          continueLabel: "C’est parti"
        }
      ],
      success: {
        title: "Youhou, c’est bien ça !",
        text:
          "Les Celtes, évidemment. On y était presque…\n\n" +
          "Guêtres, bonnet, banane : la suite se passe dehors. Le radar te guidera vers ta première régalade."
      },
      polaroidCaption: "Le départ, encore au chaud"
    },

    /* ---- Étape 2 : Brunch chez POZ (radar + mission couleur + cadenas) ---- */
    {
      id: "poz",
      kicker: "Étape 2 · Le brunch",
      title: "Le temple de la régalade",
      intro:
        "Première destination : un endroit qu’on adore tous les deux. " +
        "Le radar te dit si tu chauffes, l’itinéraire te dit quel tram ou quel métro prendre.",
      image: "",
      stickers: ["croissant", "balloon"],
      mapLabel: "Brunch POZ",
      gps: {
        placeName: "POZ Sablon, rue Joseph Stevens 11",
        revealPlaceName: false,
        // À VÉRIFIER : position estimée de POZ Sablon (rue Joseph Stevens 11, 1000 Bruxelles)
        lat: 50.84010,
        lng: 4.35380,
        radius: 45,
        hint: "Tu aimes, j’aime, on aime, et on y va.",
        rescueCode: "POZ",
        arrivalText: "Bienvenue au temple de la régalade : aujourd’hui on ne se bride pas, c’est le menu complet !",
        transitNote: "Direction le Sablon. Ouvre l’itinéraire si tu veux le trajet exact."
      },
      challenge: [
        {
          type: "color",
          prompt:
            "Pendant que le café arrive : photographie quelque chose de la couleur d’une brique bruxelloise. " +
            "Une façade, un pot de fleurs, une tasse…",
          targetColor: "#b5654a",
          colorName: "brique",
          tolerance: 26,
          minShare: 0.05,
          skipAfter: 3,
          photoCaption: "Chasse à la brique"
        },
        {
          type: "lock",
          charset: "0123456789",
          combination: "3101",
          prompt:
            "Un cadenas garde la suite de la journée. La combinaison ? " +
            "Le jour puis le mois où notre histoire a commencé.",
          hints: [
            "C’était en hiver, il y a presque 11 ans.",
            "Le tout dernier jour d’un mois.",
            "Le 31 janvier 2016."
          ]
        }
      ],
      success: {
        title: "Clic ! Le cadenas cède.",
        text:
          "Le 31 janvier, évidemment.\n\n" +
          "Termine ton assiette tranquillement : la prochaine page t’emmène mettre les mains dans la terre."
      },
      polaroidCaption: "Brunch chez POZ"
    },

    /* ---- Étape 3 : Atelier poterie (radar + puzzle + dessin) ---- */
    {
      id: "atelier",
      kicker: "Étape 3 · Activité créative surprise",
      title: "Le puzzle de l’atelier",
      intro:
        "Direction un atelier secret. Une fois sur place, un puzzle te révélera ce que j’ai réservé.",
      image: "",
      stickers: ["vase", "mountain"],
      mapLabel: "Atelier poterie",
      gps: {
        // ATELIER À DÉFINIR : nom, adresse et coordonnées à compléter
        placeName: "Atelier poterie (à définir)",
        revealPlaceName: false,
        lat: 50.83300,
        lng: 4.36000,
        radius: 45,
        hint: "Un endroit où l’on fait tourner la terre.",
        rescueCode: "ARGILE",
        arrivalText: "Tu y es ! Reconstitue l’illustration pour découvrir l’activité.",
        transitNote: ""
      },
      challenge: [
        {
          type: "puzzle",
          prompt:
            "Touche deux tuiles pour les échanger (ou fais-en glisser une sur l’autre). " +
            "Reconstitue l’illustration pour découvrir la surprise.",
          imageSrc: "",
          illustration: { title: "Atelier poterie", subtitle: "mains dans la terre" },
          revealTitle: "Atelier poterie",
          revealText:
            "Tu vas façonner ta propre pièce en céramique. Elle sera cuite au four et prête dans quelques semaines.",
          hints: []
        },
        {
          type: "drawing",
          prompt:
            "Avant de toucher la terre, dessine ici ce que tu rêves de créer. " +
            "Dans quelques semaines, on comparera avec le vrai !",
          caption: "Ma future création, imaginée",
          colors: ["#2b2a28", "#e29578", "#a9c5a6", "#eac07a", "#9cc3dd"],
          saveLabel: "Ranger le dessin dans le carnet",
          skipLabel: "Passer cette page"
        }
      ],
      success: {
        title: "Les mains dans la terre",
        text:
          "Profite de l’atelier. Quand ta pièce sera prête pour la cuisson, rouvre le carnet.\n\n" +
          "Prochaine page : une pause café avec vue sur les toits de Bruxelles."
      },
      polaroidCaption: "Les mains pleines de terre"
    },

    /* ---- Étape 4 : Pause café au Schmet (radar + calque + message codé) ---- */
    {
      id: "schmet",
      kicker: "Étape 4 · La pause café",
      title: "La commande secrète",
      intro:
        "C’est près de la grande roue, place Poelaert : on en a déjà parlé. " +
        "Une fois sur place, un calque et un message codé t’attendent.",
      image: "",
      stickers: ["ferris", "cup"],
      mapLabel: "Le Schmet",
      gps: {
        placeName: "Le Schmet, rue des Quatre Bras 2",
        revealPlaceName: false,
        // À VÉRIFIER : position estimée du Schmet (rue des Quatre Bras 2, 1000 Bruxelles)
        lat: 50.83640,
        lng: 4.35470,
        radius: 45,
        hint: "C’est près de la grande roue, place Poelaert : on en a déjà parlé.",
        rescueCode: "SCHMET",
        arrivalText: "Te voilà au Schmet, « le voyou » en bruxellois. Installe-toi, la commande est codée.",
        transitNote: "Arrêts proches : Poelaert (tram) ou Louise (métro)."
      },
      challenge: [
        {
          type: "decoder",
          prompt:
            "Fais glisser le calque troué sur la grille de lettres. " +
            "Dans la bonne position, les trous laissent apparaître un nom.",
          word: "SCHMET",
          cols: 8,
          rows: 7,
          overlay: [4, 4],
          holes: [[0, 0], [2, 0], [1, 1], [3, 1], [0, 2], [2, 3]],
          solution: [3, 2],
          revealText: "Le calque confirme : tu es bien au Schmet. Maintenant, déchiffre ta commande."
        },
        {
          type: "cipher",
          prompt:
            "Ta commande t’attend sous ce code. Déchiffre-le : c’est ce que tu vas boire.",
          plainText: "CAPPUCCINO",
          shift: 3,
          answers: ["cappuccino", "cappuccinos", "capuccino", "cappucino", "un cappuccino"],
          placeholder: "Ta commande…",
          hints: [
            "C’est un code très ancien, cher à un célèbre empereur romain.",
            "Chaque lettre a avancé de trois pas dans l’alphabet. Recule-les : F devient C, D devient A…",
            "Une boisson italienne avec beaucoup de mousse."
          ]
        }
      ],
      success: {
        title: "Un cappuccino avec vue",
        text:
          "Va le commander, il est pour toi. Et profite de la vue sur les toits.\n\n" +
          "Quand la nuit tombera, rallume le radar pour la dernière page."
      },
      polaroidCaption: "Cappuccino au Schmet"
    },

    /* ---- Étape 5 : Dîner chez Primo (radar + constellation + morse → finale) ---- */
    {
      id: "primo",
      kicker: "Étape 5 · Point final du soir",
      title: "La dernière page",
      intro:
        "La nuit tombe tôt en janvier. Une dernière vadrouille, et le carnet se refermera sur une jolie surprise.",
      image: "",
      stickers: ["pasta", "heart"],
      mapLabel: "Primo",
      gps: {
        placeName: "Primo, chaussée de Vleurgat 175",
        revealPlaceName: false,
        // À VÉRIFIER : position estimée de Primo (chaussée de Vleurgat 175, 1050 Ixelles)
        lat: 50.82060,
        lng: 4.36330,
        radius: 45,
        hint: "Tu aimes, j’aime, et c’est parti.",
        rescueCode: "PRIMO",
        arrivalText: "Tu es arrivée. Avant de pousser la porte, lève les yeux vers le ciel.",
        transitNote: "Arrêt de tram proche : Vleurgat."
      },
      challenge: [
        {
          type: "stars",
          prompt: "Relie les étoiles dans l’ordre, du bout du doigt. Une constellation un peu gourmande…",
          // Une assiette de pâtes : le bord gauche, le dôme de spaghettis, puis le fond de l’assiette.
          points: [
            [10, 58], [16, 47], [22, 40], [28, 33], [36, 37], [43, 27], [51, 32], [58, 24],
            [65, 31], [72, 28], [78, 37], [84, 46], [90, 58], [82, 70], [68, 78], [50, 81],
            [32, 78], [18, 70]
          ],
          closed: true,
          revealTitle: "Une assiette de pâtes !",
          revealText: "Ce soir, c’est italien. Mais il reste un tout dernier mot à décoder…"
        },
        {
          type: "morse",
          prompt:
            "Un message en morse t’arrive : des bips courts et longs, et l’écran qui clignote. " +
            "Décode-le avec l’alphabet ci-dessous… puis donne-le-moi à ta façon.",
          word: "BISOU",
          answers: ["bisou", "bisous", "un bisou"],
          unit: 0.17,
          placeholder: "Le mot décodé…",
          hints: [
            "Le mot fait 5 lettres.",
            "Il commence par B (−···) et finit par U (··−).",
            "Ça se donne, ça se reçoit, et ça ne coûte rien."
          ]
        }
      ],
      success: null,
      polaroidCaption: "Dîner chez Primo"
    }
  ],

  /* ---------- Page finale ---------- */
  finale: {
    kicker: "Samedi soir · fin du carnet",
    title: "Joyeux anniversaire, Poulette",
    seal: {
      hint: "Garde le doigt appuyé sur le cachet de cire pour ouvrir la lettre.",
      monogram: "L"
    },
    // BROUILLON à remplacer par ta lettre.
    message:
      "Le Rallye de Marchin, le ski à Maastricht, le Maroc, la Turquie, et cet appartement qu’on a retapé de nos mains. " +
      "Presque onze ans d’aventures, et aujourd’hui une journée de vadrouille de plus.\n\n" +
      "Merci d’être exactement qui tu es. Merci pour les fous rires, les brunchs et toutes les pages qu’il nous reste à écrire.\n\n" +
      "Joyeux anniversaire.",
    signature: "Love you Poulette !",
    cake: {
      title: "Souffle tes bougies",
      intro: "Le micro de ton téléphone t’écoute : souffle fort vers le bas de l’écran.",
      candles: 5,
      age: "27",                         // inscrit sur le gâteau ("" pour ne rien écrire)
      startLabel: "Allumer les bougies",
      fallbackLabel: "Pas de micro ? Touche les flammes une par une",
      wish: "Fais un vœu… et garde-le secret.",
      sticker: "star"
    },
    photoPrompt: "Une dernière photo, pour clore la journée",
    photoCaption: "Le mot de la fin",
    galleryTitle: "Ton carnet Polaroïd",
    exportLabel: "Télécharger la planche souvenir",
    sheetTitle: "Le carnet de Poulette",
    sheetSubtitle: "Bruxelles · samedi 16 janvier 2027"
  }
};
