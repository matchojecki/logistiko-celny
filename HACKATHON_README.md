# Doświadczenia z hackathonu - Open Mercato Developer Feedback

## Zespół: Logistiko Celny

---

## System modułów

System auto-discovery modułów to najsilniejsza strona platformy. Wystarczy umieścić pliki w odpowiedniej strukturze katalogów (`api/`, `backend/`, `data/`, `components/`), a platforma automatycznie je rejestruje, routuje i podłącza do aplikacji. Od zera do działającego endpointu API w kilka minut - bez ręcznej konfiguracji routera, bez middleware.

Podejście convention-over-configuration sprawia, że czas idzie na budowanie funkcjonalności, a nie na konfigurację. `acl.ts`, `di.ts`, `setup.ts` - każdy plik ma jasną odpowiedzialność i platforma automatycznie go wykrywa.

## Co działało dobrze

**Integracja MikroORM**: Definiowanie encji dekoratorami i generowanie migracji przez `yarn db:generate` działa sprawnie. Kolumny JSONB były kluczowe dla naszego przypadku - przechowywanie danych wyekstrahowanych przez AI i drzew taryf bez sztywnego schematu.

**Konwencje API routes**: Pattern `route.ts` z eksportami metod HTTP (`GET`, `POST`, `PATCH`, `DELETE`) plus `metadata` do autentykacji i `openApi` do dokumentacji jest czysty i czytelny. Automatyczny prefix ścieżek nazwą modułu eliminuje konflikty.

**Wbudowana wielodostępność**: Każda encja automatycznie dostaje `tenantId` i `organizationId`. W projekcie hackathonowym normalnie by się to zignorowało, ale mając to od startu nasz moduł jest production-ready bez późniejszego retrofittingu.

**UI primitives**: `Page`, `PageHeader`, `PageBody` z `@open-mercato/ui` dały nam spójny wygląd od razu. Utility `apiCall` z typowanymi odpowiedziami oszczędził pisania wrapperów na fetch.

**Dark mode**: Aplikacja ma ciemny motyw i wszystkie klasy CSS (`text-foreground`, `bg-muted`, `border-border`) są theme-aware. Nasze komponenty po prostu używają tych samych klas i wszystko jest spójne.

## Punkty tarcia

**Złożoność narzędzi budowania**: Monorepo używa Turbo do orkiestracji, a `yarn dev` uruchamia `build:packages && watch:packages & sleep 3 && dev:app`. Początkowy krok `build:packages` trwa długo i wygląda jakby się zawiesił. `yarn build` potrafi wisieć w nieskończoność - nauczyliśmy się używać `npx next build` bezpośrednio z katalogu aplikacji.

**Konwencje encji różnią się od oczekiwanych**: Encje w tym codebase NIE rozszerzają `BaseEntity` - używają surowych dekoratorów MikroORM z ręcznymi kolumnami `id`, `createdAt`, `tenantId`, `organizationId`. Początkowo podążaliśmy za standardowymi wzorcami MikroORM i musieliśmy się dostosować.

**Efekty uboczne generowania migracji**: `yarn db:generate` generuje migracje dla WSZYSTKICH modułów w monorepo, nie tylko tego zmienionego. Po każdym uruchomieniu trzeba było usuwać zbędne pliki snapshotów i migracji z innych modułów i przywracać je przez `git checkout`.

**Superadmin z null organization**: Użytkownik superadmin ma `auth.orgId = null`, co oznacza, że każda trasa API filtrująca po `organizationId` zwraca zero wyników dla superadmina. To jest by design dla dostępu cross-tenant, ale to łatwa pułapka - musieliśmy uczynić filtry `organizationId` warunkowymi we wszystkich naszych trasach.

**`em.create()` wymaga `createdAt`**: `em.create()` w tym codebase wymaga jawnego przekazania `createdAt: new Date()`. Bez tego pole jest undefined i insert się nie udaje. To nie jest domyślne zachowanie MikroORM i nas zaskoczyło.

## Co byśmy zasugerowali

1. **Dokumentacja wzorca encji** - przewodnik "tworzenie pierwszej encji" pokazujący dokładne dekoratory i wymagane kolumny zaoszczędziłby nowym developerom modułów sporo czasu.
2. **Generowanie migracji per moduł** - flaga typu `yarn db:generate --module=logistiko_celny` pozwoliłaby uniknąć ręcznego czyszczenia.
3. **Szybszy start dev** - krok `build:packages` mógłby być pomijany jeśli foldery `dist/` już istnieją i źródła się nie zmieniły.

## Podsumowanie

Open Mercato to solidna baza do szybkiego budowania modułów biznesowych. System auto-discovery i wbudowana wielodostępność to prawdziwe mnożniki produktywności. Tarcie dotyczy głównie toolingu i nieudokumentowanych konwencji - rzeczy, które wygładziłyby się przy lepszej dokumentacji onboardingowej. Na hackathonie platforma pozwoliła nam skupić się niemal wyłącznie na logice domenowej (przetwarzanie dokumentów celnych) zamiast na infrastrukturze, a to dokładnie to, co dobry framework powinien robić.
