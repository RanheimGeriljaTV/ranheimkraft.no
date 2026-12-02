#!/usr/bin/env python3
"""
Ranheim Kraft – Felles synkroniseringsmotor for subprosjekter.
Holder frittstående klientside-verktøy (Quiz-Kraft, QR-Kraft, m.fl.)
100 % oppdatert mot oppstrøms GitHub-repositorier.
"""

import os
import sys
import shutil
import tempfile
import subprocess
import argparse
import re

if hasattr(sys.stdout, 'reconfigure'):
    sys.stdout.reconfigure(encoding='utf-8')
if hasattr(sys.stderr, 'reconfigure'):
    sys.stderr.reconfigure(encoding='utf-8')

# Umami-ID for ranheimkraft.no. Brukes av alle synkede verktøy, så besøkene telles
# sammen med resten av nettsiden. Den gamle verktøy-ID-en (7618ae03-…) gir 404
# hos Umami (november 2026) og skal ikke brukes.
UMAMI_WEBSITE_ID = "72428774-6e80-43be-a634-be18d6c2ff20"
# Feil samles her, slik at hele kjøringen fullføres (de andre prosjektene blir synket),
# men jobben likevel blir rød når noe har feilet. Se main().
FAILURES = []


def report_failure(name, error):
    FAILURES.append(f"{name}: {error}")
    print(f"❌ Feil ved synkronisering av {name}: {error}")


UMAMI_TAG = ('<script defer src="https://cloud.umami.is/script.js" '
             f'data-website-id="{UMAMI_WEBSITE_ID}"></script>')


def ensure_umami(html):
    """Legger inn Umami med riktig ID, eller retter ID-en hvis oppstrøms har en annen."""
    if "cloud.umami.is" in html:
        return re.sub(r'data-website-id="[^"]+"', f'data-website-id="{UMAMI_WEBSITE_ID}"', html)
    return html.replace("</head>", f"  <!-- Umami Analytics -->\n  {UMAMI_TAG}\n</head>", 1)


def sync_quiz_kraft(root_dir):
    print("\n==================================================")
    print("🔄 Synkroniserer: Quiz Kraft (RanheimGeriljaTV/Quiz-Kraft)")
    print("==================================================")
    temp_dir = tempfile.mkdtemp(prefix="sync_quiz_")
    try:
        cmd = ["git", "clone", "--depth", "1", "https://github.com/RanheimGeriljaTV/Quiz-Kraft.git", temp_dir]
        subprocess.run(cmd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)

        assets_quiz = os.path.join(root_dir, "assets", "quiz")
        os.makedirs(assets_quiz, exist_ok=True)

        # 1. Kopier alle CSS-filer
        src_css = os.path.join(temp_dir, "css")
        if os.path.exists(src_css):
            for f in os.listdir(src_css):
                shutil.copy2(os.path.join(src_css, f), os.path.join(assets_quiz, f))
                print(f"  ✓ css/{f} -> assets/quiz/{f}")

        # 2. Kopier alle JS-filer
        src_js = os.path.join(temp_dir, "js")
        if os.path.exists(src_js):
            for f in os.listdir(src_js):
                shutil.copy2(os.path.join(src_js, f), os.path.join(assets_quiz, f))
                print(f"  ✓ js/{f} -> assets/quiz/{f}")

        # 3. Kopier vendor (xlsx.full.min.js)
        src_vendor = os.path.join(temp_dir, "vendor")
        if os.path.exists(src_vendor):
            for f in os.listdir(src_vendor):
                shutil.copy2(os.path.join(src_vendor, f), os.path.join(assets_quiz, f))
                print(f"  ✓ vendor/{f} -> assets/quiz/{f}")

        # 4. Post-prosessering for app.js (trygg oppstart)
        app_js_path = os.path.join(assets_quiz, "app.js")
        if os.path.exists(app_js_path):
            with open(app_js_path, "r", encoding="utf-8") as f:
                code = f.read()

            # Sikre readyState runner
            if "document.addEventListener('DOMContentLoaded', () => {" in code:
                code = code.replace(
                    "document.addEventListener('DOMContentLoaded', () => {",
                    "function initQuizApp() {"
                )
                last_idx = code.rfind("});")
                if last_idx != -1:
                    runner = """}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initQuizApp);
} else {
  initQuizApp();
}
"""
                    code = code[:last_idx] + runner + code[last_idx + 3:]

            # Sikre nøyaktig enkle backticks på font scale
            code = code.replace("``${px}px``", "`${px}px`")
            if "`${px}px`" not in code:
                code = code.replace("${px}px", "`${px}px`")

            with open(app_js_path, "w", encoding="utf-8") as f:
                f.write(code)
            print("  ✓ Kjørt post-prosessering for app.js")

        # 5. Post-prosessering for excel-export.js (korrekt sti til ExcelJS / SheetJS)
        excel_path = os.path.join(assets_quiz, "excel-export.js")
        if os.path.exists(excel_path):
            with open(excel_path, "r", encoding="utf-8") as f:
                e_code = f.read()
            e_code = e_code.replace("vendor/xlsx.full.min.js", "assets/quiz/xlsx.full.min.js")
            e_code = e_code.replace("vendor/exceljs.min.js", "assets/quiz/exceljs.min.js")
            with open(excel_path, "w", encoding="utf-8") as f:
                f.write(e_code)

        # 6. Post-prosessering for print.css og style.css
        style_css = os.path.join(assets_quiz, "style.css")
        if os.path.exists(style_css):
            with open(style_css, "r", encoding="utf-8") as f:
                s_code = f.read()
            stray = "  font-weight: 700;\n  padding: 0.35rem 0.6rem;\n  border-radius: 6px;\n  cursor: pointer;\n  transition: all 0.15s ease;\n}"
            s_code = s_code.replace(stray, "")
            s_code = s_code.replace(stray.replace("\n", "\r\n"), "")
            with open(style_css, "w", encoding="utf-8") as f:
                f.write(s_code)

        print_css = os.path.join(assets_quiz, "print.css")
        if os.path.exists(print_css):
            with open(print_css, "r", encoding="utf-8") as f:
                p_code = f.read()
            if ".site-header" not in p_code:
                p_code = p_code.replace(
                    ".no-print,",
                    ".no-print,\n  .site-header,\n  .site-nav,\n  .site-footer,\n  #vipps-widget,\n  #feedback-modal,"
                )
                with open(print_css, "w", encoding="utf-8") as f:
                    f.write(p_code)

        # 7. Oppdater HTML-strukturen i quiz.html
        quiz_html_path = os.path.join(root_dir, "quiz.html")
        src_index_path = os.path.join(temp_dir, "index.html")

        if os.path.exists(quiz_html_path) and os.path.exists(src_index_path):
            with open(src_index_path, "r", encoding="utf-8") as f:
                src_html = f.read()

            # Trekk ut innholdet inni <div class="app-container" ...> ... </div>
            m = re.search(r'(<div class="app-container"[^>]*>[\s\S]*?</div>\s*<!-- \s*Skript og biblioteker|<div class="app-container"[^>]*>[\s\S]*?</div>\s*<script)', src_html)
            if not m:
                # Fallback: trekk ut alt mellom body start og script start
                m = re.search(r'<body>([\s\S]*?)<script src="vendor/', src_html)

            app_container_html = ""
            if m:
                extracted = m.group(1)
                # Kutt eventuell script-kommentar i slutten
                for end_marker in ["<!--  Skript", "<!-- Skript", "<script"]:
                    if end_marker in extracted:
                        extracted = extracted[:extracted.find(end_marker)].strip()
                app_container_html = extracted

            if app_container_html:
                # Bygg komplett oppdatert quiz.html
                with open(quiz_html_path, "r", encoding="utf-8") as f:
                    current_quiz_html = f.read()

                # Finn header og footer. find() gir -1 når en markør mangler, og da ville skjøtingen
                # gitt en avkuttet eller duplisert quiz.html. Avbryt heller, og behold den gamle filen.
                app_idx = current_quiz_html.find("  <!-- SELVE QUIZ KRAFT APPLIKASJONEN -->")
                footer_idx = current_quiz_html.find("  <!-- BUNNSEKSJON (VIPPS, FEEDBACK, FOOTER) -->")
                if app_idx < 0 or footer_idx < 0 or footer_idx < app_idx:
                    raise RuntimeError("quiz.html mangler markørkommentarene (SELVE QUIZ KRAFT APPLIKASJONEN / BUNNSEKSJON). quiz.html ble ikke endret.")
                header_part = current_quiz_html[:app_idx]
                footer_part = current_quiz_html[footer_idx:]
                if footer_part.find("  <!-- Skript og biblioteker") < 0:
                    raise RuntimeError("quiz.html mangler «Skript og biblioteker»-markøren i bunnen. quiz.html ble ikke endret.")

                # Oppdater skriptliste i footer_part hvis nye skript mangler
                script_tags = """  <!-- Skript og biblioteker (100 % lokalt og offline) -->
  <script src="assets/quiz/exceljs.min.js"></script>
  <script src="assets/quiz/xlsx.full.min.js"></script>
  <script src="assets/quiz/confetti.js"></script>
  <script src="assets/quiz/scoring.js"></script>
  <script src="assets/quiz/round-analysis.js"></script>
  <script src="assets/quiz/storage.js"></script>
  <script src="assets/quiz/excel-export.js"></script>
  <script src="assets/quiz/spreadsheet.js"></script>
  <script src="assets/quiz/app.js"></script>
  <script defer src="assets/vipps.js"></script>
  <script defer src="assets/feedback.js"></script>
  <script>
    const yEl = document.getElementById('year');
    if (yEl) yEl.textContent = new Date().getFullYear();
  </script>
</body>
</html>"""

                footer_part = footer_part[:footer_part.find("  <!-- Skript og biblioteker")] + script_tags

                new_quiz_html = header_part + "  <!-- SELVE QUIZ KRAFT APPLIKASJONEN -->\n  " + app_container_html + "\n\n" + footer_part

                with open(quiz_html_path, "w", encoding="utf-8") as f:
                    f.write(new_quiz_html)
                print("  ✓ Oppdatert quiz.html med nyeste HTML-struktur og skript")

        print("✅ Quiz Kraft er 100 % synkronisert!")

    except Exception as e:
        report_failure("Quiz Kraft", e)
    finally:
        shutil.rmtree(temp_dir, ignore_errors=True)


def sync_qr_kraft(root_dir):
    print("\n==================================================")
    print("🔄 Synkroniserer: QR Kraft (RanheimGeriljaTV/QR-Kraft)")
    print("==================================================")
    temp_dir = tempfile.mkdtemp(prefix="sync_qr_")
    try:
        cmd = ["git", "clone", "--depth", "1", "https://github.com/RanheimGeriljaTV/QR-Kraft.git", temp_dir]
        subprocess.run(cmd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)

        mappings = [
            ("assets/css/style.css", "assets/qr-style.css"),
            ("assets/js/qr-engine.js", "assets/qr-js/qr-engine.js"),
            ("assets/vendor/qr-code-styling.js", "assets/vendor/qr-code-styling.js"),
        ]

        copied_count = 0
        for src_rel, dst_rel in mappings:
            src_path = os.path.join(temp_dir, src_rel)
            dst_path = os.path.join(root_dir, dst_rel)
            if os.path.exists(src_path):
                os.makedirs(os.path.dirname(dst_path), exist_ok=True)
                shutil.copy2(src_path, dst_path)
                copied_count += 1
                print(f"  ✓ {src_rel} -> {dst_rel}")

        print(f"✅ QR Kraft: {copied_count} filer synkronisert.")

    except Exception as e:
        report_failure("QR Kraft", e)
    finally:
        shutil.rmtree(temp_dir, ignore_errors=True)


def sync_tabell_kraft(root_dir):
    print("\n==================================================")
    print("🔄 Synkroniserer: Tabell Kraft (RanheimGeriljaTV/Kraft-Tabell-tips)")
    print("==================================================")
    temp_dir = tempfile.mkdtemp(prefix="sync_tabell_")
    try:
        cmd = ["git", "clone", "--depth", "1", "https://github.com/RanheimGeriljaTV/Kraft-Tabell-tips.git", temp_dir]
        subprocess.run(cmd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)

        dst_tabell = os.path.join(root_dir, "tabell")
        os.makedirs(dst_tabell, exist_ok=True)

        # 1. css
        src_css = os.path.join(temp_dir, "css")
        if os.path.exists(src_css):
            dst_css = os.path.join(dst_tabell, "css")
            os.makedirs(dst_css, exist_ok=True)
            for f in os.listdir(src_css):
                shutil.copy2(os.path.join(src_css, f), os.path.join(dst_css, f))
                print(f"  ✓ css/{f} -> tabell/css/{f}")

        # 2. js
        src_js = os.path.join(temp_dir, "js")
        if os.path.exists(src_js):
            dst_js = os.path.join(dst_tabell, "js")
            os.makedirs(dst_js, exist_ok=True)
            for f in os.listdir(src_js):
                shutil.copy2(os.path.join(src_js, f), os.path.join(dst_js, f))
                print(f"  ✓ js/{f} -> tabell/js/{f}")

        # 3. index.html med Umami Analytics
        src_html = os.path.join(temp_dir, "index.html")
        if os.path.exists(src_html):
            with open(src_html, "r", encoding="utf-8") as f:
                html = f.read()

            # Umami analytics
            html = ensure_umami(html)

            dst_html = os.path.join(dst_tabell, "index.html")
            with open(dst_html, "w", encoding="utf-8") as f:
                f.write(html)
            print("  ✓ index.html -> tabell/index.html")

        # 4. Live FotMob tabell og Supabase fasit
        src_script = os.path.join(temp_dir, "scripts", "update_obos_standings.py")
        if os.path.exists(src_script):
            dst_script_dir = os.path.join(root_dir, "scripts")
            os.makedirs(dst_script_dir, exist_ok=True)
            shutil.copy2(src_script, os.path.join(dst_script_dir, "update_obos_standings.py"))
            try:
                subprocess.run([sys.executable, os.path.join(dst_script_dir, "update_obos_standings.py"), "--repo-dir", dst_tabell], check=True)
                print("  ✓ Live FotMob tabell og Supabase fasit oppdatert")
            except Exception as se:
                report_failure("Tabell Kraft (tabelloppdatering)", se)

        print("✅ Tabell Kraft synkronisert.")

    except Exception as e:
        report_failure("Tabell Kraft", e)
    finally:
        shutil.rmtree(temp_dir, ignore_errors=True)



def sync_trd_events(root_dir):
    print("\n==================================================")
    print("🔄 Synkroniserer: TRD Events (RanheimGeriljaTV/TRD-Live)")
    print("==================================================")
    temp_dir = tempfile.mkdtemp(prefix="sync_trd_")
    try:
        cmd = ["git", "clone", "--depth", "1", "https://github.com/RanheimGeriljaTV/TRD-Live.git", temp_dir]
        subprocess.run(cmd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)

        dst_events = os.path.join(root_dir, "events")
        os.makedirs(dst_events, exist_ok=True)

        # 1. css
        src_css = os.path.join(temp_dir, "css")
        if os.path.exists(src_css):
            dst_css = os.path.join(dst_events, "css")
            os.makedirs(dst_css, exist_ok=True)
            for f in os.listdir(src_css):
                shutil.copy2(os.path.join(src_css, f), os.path.join(dst_css, f))
                print(f"  ✓ css/{f} -> events/css/{f}")

        # 2. js
        src_js = os.path.join(temp_dir, "js")
        if os.path.exists(src_js):
            dst_js = os.path.join(dst_events, "js")
            os.makedirs(dst_js, exist_ok=True)
            for f in os.listdir(src_js):
                shutil.copy2(os.path.join(src_js, f), os.path.join(dst_js, f))
                print(f"  ✓ js/{f} -> events/js/{f}")

        # 3. index.html med Umami og relative lenker
        src_html = os.path.join(temp_dir, "index.html")
        if os.path.exists(src_html):
            with open(src_html, "r", encoding="utf-8") as f:
                html = f.read()

            # Umami analytics
            html = ensure_umami(html)

            # Relativ navigasjon
            html = html.replace('href="https://ranheimkraft.no"', 'href="../index.html"')
            html = html.replace('href="https://ranheimkraft.no/tabell/"', 'href="../tabell/"')
            html = html.replace('href="https://ranheimkraft.no/quiz.html"', 'href="../quiz.html"')
            html = html.replace('href="https://ranheimkraft.no/qr.html"', 'href="../qr.html"')

            dst_html = os.path.join(dst_events, "index.html")
            with open(dst_html, "w", encoding="utf-8") as f:
                f.write(html)
            print("  ✓ index.html -> events/index.html")

        print("✅ TRD Events synkronisert.")

    except Exception as e:
        report_failure("TRD Events", e)
    finally:
        shutil.rmtree(temp_dir, ignore_errors=True)


def sync_build_branch(root_dir, name, repo, dest_folder, temp_prefix):
    """
    Felles synk for Vite-apper (Kraft-Fryer, Kraft-Skatt m.fl.). Appen bygges i sitt
    eget repo, og de ferdige filene legges i grenen «build». Her kopieres de bare inn,
    uten byggesteg.
    """
    print("\n==================================================")
    print(f"🔄 Synkroniserer: {name} (RanheimGeriljaTV/{repo}, gren build)")
    print("==================================================")
    temp_dir = tempfile.mkdtemp(prefix=temp_prefix)
    dst = os.path.join(root_dir, dest_folder)
    staging = dst + ".ny"
    try:
        cmd = ["git", "clone", "--depth", "1", "--branch", "build",
               f"https://github.com/RanheimGeriljaTV/{repo}.git", temp_dir]
        subprocess.run(cmd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)

        if not os.path.exists(os.path.join(temp_dir, "index.html")):
            raise FileNotFoundError("index.html mangler i build-grenen")

        # Bygg den nye mappen ved siden av, og bytt først når alt er klart.
        # Filnavnene har hash (index-AbC123.js), så den gamle mappen erstattes helt
        # for at utdaterte filer ikke skal bli liggende igjen.
        shutil.rmtree(staging, ignore_errors=True)
        shutil.copytree(temp_dir, staging, ignore=shutil.ignore_patterns(".git"))

        # Umami Analytics (felles ID, se UMAMI_WEBSITE_ID øverst)
        html_path = os.path.join(staging, "index.html")
        with open(html_path, "r", encoding="utf-8") as f:
            html = f.read()
        html = ensure_umami(html)
        with open(html_path, "w", encoding="utf-8") as f:
            f.write(html)

        if os.path.exists(dst):
            shutil.rmtree(dst)
        os.rename(staging, dst)

        count = sum(len(files) for _, _, files in os.walk(dst))
        print(f"  ✓ {count} filer -> {dest_folder}/ (med Umami)")
        print(f"✅ {name} synkronisert.")

    except Exception as e:
        report_failure(name, e)
    finally:
        shutil.rmtree(temp_dir, ignore_errors=True)
        shutil.rmtree(staging, ignore_errors=True)


def sync_static_repo(root_dir, name, repo, dest_folder, temp_prefix):
    """
    Felles synk for rene statiske verktøy (ingen byggesteg). Hele repoet hentes fra «main» og
    kopieres til mappen, men uten utviklingsfiler (git, .github, *.md, .claude m.m.).
    Umami legges inn på index.html. Den nye mappen bygges ved siden av og byttes inn først
    når alt er klart, så en feil under veis ikke ødelegger siden.
    """
    print("\n==================================================")
    print(f"🔄 Synkroniserer: {name} (RanheimGeriljaTV/{repo})")
    print("==================================================")
    temp_dir = tempfile.mkdtemp(prefix=temp_prefix)
    dst = os.path.join(root_dir, dest_folder)
    staging = dst + ".ny"
    try:
        cmd = ["git", "clone", "--depth", "1",
               f"https://github.com/RanheimGeriljaTV/{repo}.git", temp_dir]
        subprocess.run(cmd, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)

        if not os.path.exists(os.path.join(temp_dir, "index.html")):
            raise FileNotFoundError("index.html mangler i repoet")

        shutil.rmtree(staging, ignore_errors=True)
        shutil.copytree(temp_dir, staging, ignore=shutil.ignore_patterns(
            ".git", ".github", ".gitignore", ".gitattributes", ".claude", ".vscode", ".idea",
            "*.md", "CLAUDE.md", "node_modules", ".env*", "*.log"))

        html_path = os.path.join(staging, "index.html")
        with open(html_path, "r", encoding="utf-8") as f:
            html = f.read()
        html = ensure_umami(html)
        with open(html_path, "w", encoding="utf-8") as f:
            f.write(html)

        if os.path.exists(dst):
            shutil.rmtree(dst)
        os.rename(staging, dst)

        count = sum(len(files) for _, _, files in os.walk(dst))
        print(f"  ✓ {count} filer -> {dest_folder}/ (med Umami)")
        print(f"✅ {name} synkronisert.")

    except Exception as e:
        report_failure(name, e)
    finally:
        shutil.rmtree(temp_dir, ignore_errors=True)
        shutil.rmtree(staging, ignore_errors=True)


def sync_kraft_signatur(root_dir):
    sync_static_repo(root_dir, "Kraft Signatur", "Kraft-Signatur", "signatur", "sync_signatur_")


def sync_kraft_fryer(root_dir):
    sync_build_branch(root_dir, "Kraft-Fryer", "Kraft-Fryer", "airfryer", "sync_fryer_")


def sync_kraft_skatt(root_dir):
    sync_build_branch(root_dir, "Kraft Lønn og Skatt", "Kraft-Skatt", "skatt", "sync_skatt_")


def sync_kraft_promille(root_dir):
    sync_build_branch(root_dir, "Kraft Promille", "Kraft-Promille", "promille", "sync_promille_")


def main():
    parser = argparse.ArgumentParser(description="Synkroniser subprosjekter for ranheimkraft.no")
    parser.add_argument("--project", default="all", help="Prosjekt-ID (f.eks. 'quiz', 'qr', 'tabell', 'fryer', 'skatt', 'promille', 'signatur' eller 'all')")
    args = parser.parse_args()

    root_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
    print(f"Arbeidsområde: {root_dir}")

    target = args.project.lower().strip()

    if target in ("all", "quiz", "quiz-kraft"):
        sync_quiz_kraft(root_dir)

    if target in ("all", "qr", "qr-kraft"):
        sync_qr_kraft(root_dir)

    if target in ("all", "tabell", "tabell-kraft", "tipping"):
        sync_tabell_kraft(root_dir)

    if target in ("all", "events", "trd", "trd-live"):
        sync_trd_events(root_dir)

    if target in ("all", "fryer", "airfryer", "kraft-fryer"):
        sync_kraft_fryer(root_dir)

    if target in ("all", "skatt", "kraft-skatt", "lonn"):
        sync_kraft_skatt(root_dir)

    if target in ("all", "promille", "kraft-promille"):
        sync_kraft_promille(root_dir)

    if target in ("all", "signatur", "kraft-signatur"):
        sync_kraft_signatur(root_dir)

    if FAILURES:
        print(f"\n⚠️ Synkroniseringskjøring ferdig, men {len(FAILURES)} feil:")
        for item in FAILURES:
            print(f"  - {item}")
        sys.exit(1)

    print("\n🎉 Synkroniseringskjøring fullført!")


if __name__ == "__main__":
    main()
