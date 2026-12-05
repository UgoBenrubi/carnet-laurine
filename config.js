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

  /* ---------- Les étapes du samedi ----------
     Chaque étape :
       id               identifiant unique (sert aussi au nom des photos)
       kicker, title    sur-titre et titre de la page
       intro            texte affiché au début de l’étape
       image            image facultative affichée sous l’intro ("" = aucune)
       gps              null, ou un objet de guidage radar :
                          placeName        nom du lieu (affiché seulement si revealPlaceName = true)
                          revealPlaceName  true/false
                          lat, lng         coordonnées de la cible
                          radius           rayon de déblocage en mètres
                          hint             phrase d’orientation sous le radar
                          rescueCode       code de secours manuel (en cas de dérive GPS)
                          arrivalText      message affiché à l’arrivée
       challenge        null, ou une épreuve (type : riddle | lock | puzzle | cipher)
                          hints : liste d’indices progressifs (facultative, 3 max conseillé)
       success          { title, text } affichés une fois l’étape réussie
       polaroidCaption  légende du Polaroïd de l’étape
     La DERNIÈRE étape ouvre directement la page finale après le radar.
  ------------------------------------------------------------------------ */
  steps: [

    /* ---- Étape 1 : Départ au chaud (énigme + message audio) ---- */
    {
      id: "depart",
      kicker: "Étape 1 · Départ au chaud",
      title: "Le premier mot",
      intro:
        "Avant d’affronter le froid de janvier, une petite énigme au chaud, sous la couette ou devant ton café. " +
        "Écoute d’abord le message, puis réponds.",
      image: "",
      gps: null,
      challenge: {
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
      success: {
        title: "Exactement.",
        text:
          "Tu t’en souviens aussi bien que moi.\n\n" +
          "Enfile tes chaussures confortables et ton écharpe : la suite se passe dehors. " +
          "Prochaine page : une place pavée de Saint-Gilles. Le radar te guidera."
      },
      polaroidCaption: "Le départ, encore au chaud"
    },

    /* ---- Étape 2 : Trajet et observation (radar + cadenas rotatif) ---- */
    {
      id: "parvis",
      kicker: "Étape 2 · Trajet et observation",
      title: "Le cadenas du Parvis",
      intro:
        "Sors, et laisse-toi guider. Le radar ne te dira pas où aller, seulement si tu chauffes ou si tu refroidis. " +
        "Indice : on y trouve une grande église, des terrasses et le marché du dimanche.",
      image: "",
      gps: {
        placeName: "Parvis de Saint-Gilles",
        revealPlaceName: false,
        lat: 50.82808,
        lng: 4.34552,
        radius: 45,
        hint: "Cherche une grande place pavée au pied d’une église.",
        rescueCode: "PARVIS",
        arrivalText: "Te voilà sur le Parvis de Saint-Gilles ! Un cadenas bloque la page suivante."
      },
      challenge: {
        type: "lock",
        // Jeu de caractères des molettes : "0123456789" ou "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
        charset: "0123456789",
        combination: "1501",
        prompt:
          "Observe bien : la combinaison est une date que tu connais par cœur. " +
          "Les deux premiers chiffres sont le jour où tout a commencé pour toi, les deux derniers le mois.",
        hints: []
      },
      success: {
        title: "Clic ! Le cadenas cède.",
        text:
          "Le 15 janvier, évidemment.\n\n" +
          "Prochaine page : on monte vers le Châtelain. Une activité créative t’y attend… " +
          "mais je ne te dis pas laquelle. Rallume le radar."
      },
      polaroidCaption: "Sur le Parvis, cadenas ouvert"
    },

    /* ---- Étape 3 : Activité créative surprise (radar + puzzle 3×3) ---- */
    {
      id: "atelier",
      kicker: "Étape 3 · Activité créative surprise",
      title: "Le puzzle de l’atelier",
      intro:
        "Direction le quartier du Châtelain, ses petites rues et ses vitrines. " +
        "Une fois sur place, un puzzle te révélera ce que j’ai réservé.",
      image: "",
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
      challenge: {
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
      success: {
        title: "Les mains dans l’argile",
        text:
          "Profite de l’atelier. Quand ta tasse sera prête pour la cuisson, rouvre le carnet.\n\n" +
          "Prochaine page : une pause goûter bien méritée, du côté des étangs."
      },
      polaroidCaption: "Les mains pleines d’argile"
    },

    /* ---- Étape 4 : Pause goûter (radar + chiffre de César + 3 indices) ---- */
    {
      id: "gouter",
      kicker: "Étape 4 · Pause goûter au chaud",
      title: "Le message codé du salon de thé",
      intro:
        "Descends vers les étangs d’Ixelles. Un salon de thé t’attend, mais il faudra donner un mot de passe au comptoir.",
      image: "",
      gps: {
        placeName: "Salon de thé La Théière Bleue (Étangs d’Ixelles)",
        revealPlaceName: false,
        lat: 50.82640,
        lng: 4.37230,
        radius: 45,
        hint: "Cherche de l’eau, des arbres et des canards.",
        rescueCode: "THEIERE",
        arrivalText: "Tu es arrivée au salon de thé. Un message codé t’attend."
      },
      challenge: {
        type: "cipher",
        prompt:
          "Le salon de thé t’a laissé ce message. Déchiffre-le : c’est le mot de passe à donner au comptoir.",
        // Le texte chiffré est calculé automatiquement (décalage de César).
        plainText: "MADELEINE",
        shift: 3,
        answers: ["madeleine", "madeleines"],
        placeholder: "Le mot de passe…",
        hints: [
          "C’est un code très ancien, cher à un célèbre empereur romain.",
          "Chaque lettre a avancé de trois pas dans l’alphabet. Recule-les : D devient A, E devient B…",
          "Le mot commence par M, A, D. C’est un petit gâteau en forme de coquillage."
        ]
      },
      success: {
        title: "Une madeleine, et un thé fumant",
        text:
          "Donne le mot de passe au comptoir et installe-toi : le goûter est déjà réglé.\n\n" +
          "Quand la nuit tombera, rallume le radar pour la dernière page."
      },
      polaroidCaption: "Pause thé et madeleines"
    },

    /* ---- Étape 5 : Point final du soir (radar → page finale) ---- */
    {
      id: "diner",
      kicker: "Étape 5 · Point final du soir",
      title: "La dernière page",
      intro:
        "La nuit tombe tôt en janvier. Une dernière marche, et le carnet se refermera sur une jolie surprise.",
      image: "",
      gps: {
        placeName: "Restaurant surprise (Place Brugmann)",
        revealPlaceName: false,
        lat: 50.81660,
        lng: 4.35480,
        radius: 45,
        hint: "Repars vers l’ouest, une place élégante entre Ixelles et Uccle.",
        rescueCode: "BOUGIE",
        arrivalText: "Tu es arrivée. Pousse la porte : une table t’attend."
      },
      challenge: null,
      success: null,
      polaroidCaption: "Le dîner surprise"
    }
  ],

  /* ---------- Page finale ---------- */
  finale: {
    kicker: "Samedi soir · fin du carnet",
    title: "Joyeux anniversaire, mon amour",
    message:
      "Tu as traversé Bruxelles, ouvert un cadenas, reconstitué un puzzle, déchiffré un code et façonné une tasse. " +
      "Tout ça pour arriver ici, à cette table.\n\n" +
      "Merci d’être exactement qui tu es. Merci pour les rires, les chocolats chauds et toutes les pages qu’il nous reste à écrire.\n\n" +
      "Bon anniversaire, Laurine.",
    signature: "Avec tout mon amour",
    photoPrompt: "Une dernière photo, pour clore la journée",
    photoCaption: "Le mot de la fin",
    galleryTitle: "Ton carnet Polaroïd",
    exportLabel: "Télécharger la planche souvenir",
    sheetTitle: "Le carnet de Laurine",
    sheetSubtitle: "Bruxelles · samedi 16 janvier 2027"
  }
};
