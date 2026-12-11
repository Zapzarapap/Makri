/* Makri – Standard-Lebensmittel (Basis-Tabelle)
   Werte sind gerundete Richtwerte je Bezugsmenge (BLS-nah). Vor dem Vertrauen bitte gegenprüfen.
   Format je Zeile: [id, Name, Bezugsmenge, Einheit, Gewicht pro Einheit in g (0 = keins), kcal, Eiweiß, Kohlenhydrate, Zucker, Fett]
   Einheiten: g, ml, Stück, EL, TL. */
(function () {
  const rows = [
    // Getreide & Beilagen
    ['nudeln', 'Nudeln (trocken)', 100, 'g', 0, 360, 13, 72, 3, 1.5],
    ['reis', 'Reis (roh)', 100, 'g', 0, 355, 7, 78, 0, 0.6],
    ['haferflocken', 'Haferflocken', 100, 'g', 0, 370, 13, 59, 1, 7],
    ['vollkornbrot', 'Vollkornbrot', 100, 'g', 0, 230, 9, 41, 4, 2.5],
    ['weissbrot', 'Weißbrot', 100, 'g', 0, 265, 8, 51, 4, 2.5],
    ['sauerteigbrot', 'Sauerteigbrot (50 % Roggen, 50 % Weizen)', 100, 'g', 0, 220, 7.5, 42, 1.5, 1.5],
    ['broetchen', 'Brötchen (Weizen)', 1, 'Stück', 60, 168, 5.4, 33, 1.8, 1.2],
    ['kartoffeln', 'Kartoffeln (roh)', 100, 'g', 0, 77, 2, 17, 0.8, 0.1],
    ['couscous', 'Couscous (roh)', 100, 'g', 0, 360, 12, 73, 1, 1.5],
    ['quinoa', 'Quinoa (roh)', 100, 'g', 0, 360, 14, 57, 0.9, 6],

    // Wurst & Aufschnitt
    ['kochschinken', 'Kochschinken', 100, 'g', 0, 110, 19, 1, 0.5, 3.5],
    ['salami', 'Salami', 100, 'g', 0, 400, 22, 1, 0.5, 34],
    ['serrano-schinken', 'Serrano-Schinken', 100, 'g', 0, 250, 30, 0, 0, 14],
    ['haehnchen-aufschnitt', 'Hähnchenbrust-Aufschnitt', 100, 'g', 0, 105, 19, 1.5, 1, 2.5],
    ['mettwurst', 'Mettwurst', 100, 'g', 0, 320, 14, 1, 0.5, 29],
    ['hirsch-mettwurst', 'Hirsch-Mettwurst', 100, 'g', 0, 265, 17, 1, 0.5, 21],

    // Fleisch & Fisch
    ['haehnchenbrust', 'Hähnchenbrustfilet (roh)', 100, 'g', 0, 110, 23, 0, 0, 1.5],
    ['haehnchenoberkeule', 'Hähnchenoberkeule ohne Haut (roh)', 100, 'g', 0, 120, 20, 0, 0, 4],
    ['rinderhack', 'Rinderhack (roh, ca. 20 % Fett)', 100, 'g', 0, 230, 18, 0, 0, 17],
    ['schweinehack', 'Schweinehack (roh)', 100, 'g', 0, 250, 17, 0, 0, 20],
    ['gemischtes-hack', 'Gemischtes Hack (roh)', 100, 'g', 0, 240, 18, 0.5, 0, 18],
    ['schweineschnitzel', 'Schweineschnitzel (roh)', 100, 'g', 0, 120, 22, 0, 0, 3.5],
    ['lachs', 'Lachs (roh)', 100, 'g', 0, 200, 20, 0, 0, 13],
    ['thunfisch', 'Thunfisch (Dose, abgetropft)', 100, 'g', 0, 116, 26, 0, 0, 1],

    ['rinderbraten', 'Rinderbraten (gegart)', 100, 'g', 0, 225, 27, 0.5, 0, 12.5],

    // Milch, Milchprodukte & Eier
    ['milch', 'Milch 3,5 %', 100, 'ml', 0, 64, 3.4, 4.8, 4.8, 3.5],
    ['joghurt', 'Joghurt natur 3,5 %', 100, 'g', 0, 65, 3.5, 4.7, 4.7, 3.5],
    ['magerquark', 'Magerquark', 100, 'g', 0, 68, 12, 4, 4, 0.2],
    ['speisequark', 'Speisequark 20 %', 100, 'g', 0, 100, 12, 4, 4, 4],
    ['frischkaese', 'Frischkäse Doppelrahmstufe', 100, 'g', 0, 340, 5.5, 3.5, 3, 34],
    ['mozzarella', 'Mozzarella (Kuhmilch)', 100, 'g', 0, 250, 18, 2, 1, 19],
    ['gouda', 'Gouda (45 % Fett i. Tr.)', 100, 'g', 0, 356, 25, 1, 0.5, 27],
    ['parmesan', 'Parmesan (gerieben)', 100, 'g', 0, 390, 36, 0.5, 0.5, 27],
    ['ei', 'Ei (Größe M)', 1, 'Stück', 60, 93, 7.8, 0.7, 0.6, 6.6],
    ['butter', 'Butter', 1, 'EL', 15, 111, 0.1, 0.1, 0.1, 12.3],

    // Gemüse
    ['brokkoli', 'Brokkoli', 100, 'g', 0, 34, 2.8, 4, 1.5, 0.4],
    ['karotte', 'Karotte', 100, 'g', 0, 41, 0.9, 7, 4.7, 0.2],
    ['paprika', 'Paprika rot', 100, 'g', 0, 31, 1, 6, 4.2, 0.3],
    ['tomate', 'Tomate', 100, 'g', 0, 18, 0.9, 2.6, 2.6, 0.2],
    ['gurke', 'Gurke', 100, 'g', 0, 15, 0.7, 2, 1.7, 0.1],
    ['zwiebel', 'Zwiebel', 100, 'g', 0, 40, 1.1, 7.6, 4.2, 0.1],
    ['spinat', 'Spinat (roh)', 100, 'g', 0, 23, 2.9, 1.4, 0.4, 0.4],
    ['zucchini', 'Zucchini', 100, 'g', 0, 17, 1.2, 3.1, 2.5, 0.3],
    ['champignons', 'Champignons', 100, 'g', 0, 22, 3.1, 0.3, 0.2, 0.3],
    ['blattsalat', 'Blattsalat (Eisberg)', 100, 'g', 0, 15, 1.4, 2.2, 0.8, 0.2],

    // Obst
    ['apfel', 'Apfel', 1, 'Stück', 150, 78, 0.4, 21, 15, 0.3],
    ['banane', 'Banane', 1, 'Stück', 120, 107, 1.3, 27.6, 14.4, 0.4],
    ['orange', 'Orange', 1, 'Stück', 150, 71, 1.4, 18, 13, 0.2],
    ['erdbeeren', 'Erdbeeren', 100, 'g', 0, 32, 0.7, 7.7, 4.9, 0.3],
    ['blaubeeren', 'Blaubeeren', 100, 'g', 0, 57, 0.7, 14.5, 10, 0.3],
    ['weintrauben', 'Weintrauben', 100, 'g', 0, 69, 0.6, 18, 16, 0.2],

    // Hülsenfrüchte & Tofu
    ['linsen', 'Linsen (roh, rot)', 100, 'g', 0, 340, 24, 50, 2, 1.5],
    ['kichererbsen', 'Kichererbsen (gekocht)', 100, 'g', 0, 164, 8.9, 27.4, 4.8, 2.6],
    ['kidneybohnen', 'Kidneybohnen (gekocht)', 100, 'g', 0, 127, 8.7, 22.8, 0.3, 0.5],
    ['tofu', 'Tofu natur (fest)', 100, 'g', 0, 145, 16, 2, 0.5, 8.5],

    // Nüsse & Aufstriche
    ['mandeln', 'Mandeln', 100, 'g', 0, 580, 21, 22, 4.4, 50],
    ['erdnussbutter', 'Erdnussbutter', 100, 'g', 0, 590, 25, 20, 9, 50],
    ['honig', 'Honig', 1, 'EL', 21, 64, 0.1, 17.2, 17.2, 0],

    ['gelierzucker-2-1', 'Gelierzucker 2:1', 100, 'g', 0, 325, 0, 79, 78, 0],
    ['marmelade-selbstgemacht', 'Marmelade selbst gemacht (Richtwert, Erdbeere 2:1)', 100, 'g', 0, 170, 0.5, 40, 36, 0],

    // Öle, Essig, Würzen & Soßen
    ['olivenoel', 'Olivenöl', 1, 'EL', 13, 119, 0, 0, 0, 13],
    ['rapsoel', 'Rapsöl', 1, 'EL', 13, 119, 0, 0, 0, 13],
    ['weinessig', 'Weinessig', 100, 'ml', 0, 19, 0, 0.5, 0, 0],
    ['balsamico', 'Balsamico-Essig', 100, 'ml', 0, 88, 0.5, 17, 15, 0],
    ['senf', 'Senf mittelscharf', 1, 'TL', 5, 3, 0.2, 0.3, 0.2, 0.2],
    ['ketchup', 'Ketchup', 1, 'EL', 17, 19, 0.2, 4.3, 3.7, 0],
    ['sojasosse', 'Sojasoße', 1, 'EL', 18, 9.5, 1.4, 0.9, 0.1, 0],
    ['gemuesebruehe', 'Gemüsebrühe (Pulver, grob)', 1, 'TL', 4, 8, 0.2, 1.2, 0.2, 0.2],

    // Süßes & Snacks
    ['schokolade', 'Vollmilchschokolade', 100, 'g', 0, 535, 7.7, 59, 52, 30],
    ['butterkekse', 'Butterkekse', 100, 'g', 0, 460, 6, 68, 25, 19],
    ['chips', 'Kartoffelchips', 100, 'g', 0, 540, 6, 52, 0.5, 35],
    ['gummibaerchen', 'Gummibärchen', 100, 'g', 0, 343, 6.9, 77, 48, 0],

    ['pizzamehl', 'Pizzamehl (Weizen Type 405)', 100, 'g', 0, 350, 10.5, 74, 0.5, 1.2],
    ['pizzabasis', 'Pizzabasis (Teig mit Tomatensoße, Richtwert)', 100, 'g', 0, 197, 5.7, 38.3, 1.2, 2.4],
    ['frischhefe', 'Frische Hefe', 100, 'g', 0, 105, 12.5, 3.9, 0, 0.8],
    ['salz', 'Speisesalz', 100, 'g', 0, 0, 0, 0, 0, 0],
    ['tomatensosse', 'Tomatensoße (Passata-Art)', 100, 'g', 0, 35, 1.5, 5.5, 4.5, 1],
    ['wasser', 'Wasser', 100, 'ml', 0, 0, 0, 0, 0, 0],

    // Getränke
    ['orangensaft', 'Orangensaft', 100, 'ml', 0, 45, 0.7, 10, 9, 0.2]
  ];

  window.MAKRI_SEED = {
    version: 7,
    foods: rows.map(([id, name, refAmount, unit, weight, kcal, protein, carbs, sugar, fat]) => {
      const f = { id: 'std-' + id, name, refAmount, unit, kcal, protein, carbs, sugar, fat, builtin: true };
      if (weight) { f.weight = weight; f.weightUnit = 'g'; }
      return f;
    })
  };
})();
