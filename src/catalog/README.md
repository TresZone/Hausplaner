# catalog

Möbelkatalog: `catalog.ts` enthält Kategorien und Möbel. Jedes Möbel besteht aus einfachen Teilen (Quader, Zylinder, Kugel, Kegel). Daraus entstehen das 3D-Modell (`viewer3d/furniture.ts`) und das Draufsicht-Symbol im Grundriss (`symbol.ts`). `placement.ts` berechnet Grundfläche, Drehung und das Einrasten an Wänden.

`shelves.ts` legt fest, wo ein Ding in der Oberfläche steht (Reiter › Raum › Überschrift). Neue Möbel dort eintragen, auch mehrfach, wenn man sie an mehreren Stellen sucht; ein Test meldet vergessene. Die Kategorie am Möbel selbst (`category`) ist nur für die Liste in `docs/PLAN-FORMAT.md` und bleibt unabhängig davon.
