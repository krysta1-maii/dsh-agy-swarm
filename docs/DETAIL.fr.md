![Sous-agents avec avatars de personnages, modèles et effort de raisonnement par rôle, accompagnés d’une gestion visuelle des tâches et d’un tableau de discussion.](preview.svg)

### 1. Deux façons de démarrer

- **Commande `/swarm` à la demande** : envoyez `/swarm <tâche>` dans la discussion (utilisez `/swarm start <tâche>` si votre texte commence par un mot-clé de sous-commande comme `board`, `status` ou `stop` ; joignez fichiers ou images directement au message), ou lancez un tour depuis l’onglet vide **Whale Pod** de la session. Lorsqu’une tâche correspond à un préréglage d’équipe activé avec l’affectation automatique, l’équipe est déployée aussitôt ; sinon, le coordinateur découpe l’objectif et compose l’équipe.
- **Activation permanente dans le sélecteur de modèle** : ouvrez le **sélecteur de modèle** sous la zone de saisie et activez **Enable Whale Pod cooperation**. Les nouvelles tâches ouvrent automatiquement un tableau : en cas de correspondance avec un préréglage, la composition candidate est suggérée au coordinateur, tandis que les questions courantes ou les réponses brèves comme « continue » ne déclenchent pas de nouveau tour inutile. Désactiver l’option n’interrompt pas un tour en cours.

### 2. Rôles distincts et boucle de vérification

1. **Coordinateur** (`@coordinator`) : pilote le découpage global et la synthèse finale. Il attribue à chaque exécutant un périmètre clair et des chemins de fichiers sans chevauchement, puis effectue la vérification transversale une fois toutes les tâches validées.
2. **Exécutants** (`@frontend`, `@backend`, `@debugger`, `@tester`, `@docs`, etc.) : travaillent en parallèle dans des contextes isolés et publient des **rapports** numérotés sur le tableau partagé (les rapports rapprochés sont regroupés brièvement avant de réveiller le coordinateur).
3. **Vérificateurs indépendants** (`@verifier-*`) : contrôlent chaque rapport selon les critères d’acceptation et prononcent **validé** (`pass`) ou **modifications demandées** (`changes`) ; le tour ne se clôt qu’après validation complète.

### 3. Préréglages de tâches, modèles et effort de raisonnement

Rendez-vous dans **Paramètres → Whale Pod** pour adapter le flux multi-agents à vos besoins :

- **Préréglages intégrés et personnalisés** : choisissez parmi six modèles d’équipe prêts à l’emploi — **Lean delivery** (dév + tests), **Full-stack team** (frontend + backend + tests + revue), **Frontend experience**, **Quality delivery** (avec contrôle sécurité), **Docs and research** et **Maintenance** (débogage + refactorisation + régression) — ou créez vos propres règles à partir de 10 rôles spécialisés selon le type de tâche ou des mots-clés.
- **Modèle et effort de raisonnement par rôle** : définissez un modèle commun ou **attribuez un fournisseur, un modèle et un effort de raisonnement dédiés à chaque rôle** — par exemple un modèle à réflexion approfondie avec effort élevé pour le débogage ou la revue de code, et un modèle rapide pour les retouches courantes ou la documentation. Laissez vide pour hériter du modèle de la session ou du modèle de sous-agent par défaut.
- **Garde-fous d’échelle et de sécurité** : réglez le **nombre maximal d’exécutants par tour**, l’intervalle de surveillance silencieuse et la **liste noire de modèles**.

### 4. Gestion visuelle des tâches et tableau de discussion

Ouvrez l’onglet **Whale Pod** en haut ou dans la barre latérale de la session pour suivre et piloter l’avancement à travers quatre vues :

- **Overview** : affiche l’objectif, la progression globale, la prochaine action attendue et la chaîne **Tâche · Rapport · Revue** de chaque membre, avec copie du résumé et export du bilan (ainsi que l’arbre de tâches lorsque l’extension **Chronologie** est activée).
- **Board** : consigne publiquement chaque mission, rapport et revue sous un `#numéro` filtrable par membre ou mot-clé. La zone de saisie propose deux modes :
  - **Public post** : publie sur le tableau et réveille les destinataires via `@membre` (ou `@groupe`, `@workers`, `@verifiers`, `@all`) ;
  - **Direct message** : envoie une consigne privée à un membre déjà démarré sans écrire sur le tableau public.
- **Members** : présente l’avatar de personnage, l’état en direct, le modèle et l’effort de raisonnement de chaque rôle ; permet de relancer en un clic un membre mis en pause, d’ajuster sa mission ou de le retirer.
- **Graph** : visualise les liens de délégation, les mentions et les relations de vérification, avec relecture étape par étape et affichage plein écran.

### 5. Commandes principales et prérequis

| Commande | Description |
| --- | --- |
| `/swarm <tâche>` / `/swarm start <tâche>` | Démarrer un nouveau tour de collaboration Whale Pod |
| `/swarm board [depuisN°] [@membre]` | Consulter les messages du tableau (depuis `#n°` ou filtrés par `@membre`) |
| `/swarm status` | Vérifier l’état des membres et l’avancement des validations |
| `/swarm post @membre <message>` | Publier sur le tableau et réveiller le membre ou le groupe mentionné |
| `/swarm tell @membre <message>` | Envoyer un message privé à un membre déjà démarré |
| `/swarm revise @membre <nouvelleMission>` | Mettre à jour la mission d’un membre et relancer sa validation |
| `/swarm model @membre <fournisseur> <modèle>` | Changer le modèle d’un membre en attente ou en pause |
| `/swarm remove @membre` / `/swarm stop` | Retirer un membre ou arrêter le tour en cours (tableau conservé en lecture seule) |
| `/swarm help` | Afficher l’aide complète des commandes |

**Prérequis :**
- **Dépôt Git pour la modification de fichiers** : l’édition parallèle s’appuie sur des arbres de travail Git afin d’isoler les fichiers de chaque rôle ; les questions, recherches ou analyses en lecture seule fonctionnent sans Git.
- **Autorisation des modèles explicites** : l’héritage du modèle par défaut fonctionne immédiatement. Si vous assignez des modèles précis à certains rôles, autorisez-les au préalable dans **Extensions → Sous-agents**.
