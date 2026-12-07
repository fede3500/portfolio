"""Carousel browser checks. Uses the same Python/Playwright setup as check_site.py."""
import json
import os
import tempfile
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = Path(tempfile.gettempdir()) / 'portfolio-carousel-checks'
OUTPUT.mkdir(exist_ok=True)
CHROME = Path(os.environ.get('LOCALAPPDATA', '')) / 'ms-playwright/chromium-1248/chrome-win64/chrome.exe'

class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass

server = ThreadingHTTPServer(('127.0.0.1', 0), partial(QuietHandler, directory=str(ROOT)))
Thread(target=server.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{server.server_port}/#projects'

try:
    with sync_playwright() as p:
        browser = p.chromium.launch(**({'executable_path': str(CHROME)} if CHROME.exists() else {}), headless=True)
        page = browser.new_page(viewport={'width':1440, 'height':1000})
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('requestfailed', lambda r: errors.append(r.url + ': ' + str(r.failure)))
        page.goto(URL)
        page.evaluate('document.fonts.ready')
        page.evaluate('document.querySelectorAll("img[loading=lazy]").forEach(e=>e.loading="eager")')
        page.wait_for_function('Array.from(document.images).every(e=>e.complete && e.naturalWidth>0)')
        track = page.locator('.projects-grid')
        carousel = page.locator('.project-carousel')
        assert page.locator('.carousel-rotation').count() == 0
        original_cards = page.locator('.project-card').evaluate_all('cards=>cards.map(e=>e.outerHTML)')
        responsive = []
        for width, count, dots in [(320,1,6),(390,1,6),(768,2,3),(1024,3,2),(1440,3,2),(1920,3,2)]:
            page.set_viewport_size({'width':width,'height':1000})
            page.wait_for_function('(n)=>document.querySelectorAll(".carousel-dot").length===n', arg=dots)
            page.locator('.carousel-dot').first.click()
            page.wait_for_function('document.querySelector(".projects-grid").scrollLeft<1')
            visible = track.evaluate('''e=>{const r=e.getBoundingClientRect();return [...e.children].filter(c=>{
                const b=c.getBoundingClientRect();return Math.min(r.right,b.right)-Math.max(r.left,b.left)>b.width*.98;
            }).length}''')
            assert visible == count, (width, visible, count)
            assert not page.evaluate('document.documentElement.scrollWidth > innerWidth'), width
            dimensions = page.locator('.project-card').evaluate_all('cards=>cards.map(e=>e.getBoundingClientRect().height)')
            assert max(dimensions)-min(dimensions)<1, (width, dimensions)
            responsive.append({'width':width,'visible':visible,'pages':dots})
        page.set_viewport_size({'width':1440,'height':1000})
        page.wait_for_function('document.querySelectorAll(".carousel-dot").length===2')
        page.locator('.carousel-dot').first.click()
        page.locator('.carousel-next').click()
        page.wait_for_function('document.querySelector(".carousel-next").disabled')
        page.wait_for_function('document.querySelector(".projects-grid").scrollLeft>900')
        assert page.locator('.carousel-dot').last.get_attribute('aria-current') == 'true'
        assert carousel.get_attribute('data-autoplay') == 'paused'
        page.locator('.carousel-prev').click()
        page.wait_for_function('document.querySelector(".projects-grid").scrollLeft<1')
        first_card = page.locator('.project-card').first.bounding_box()
        third_card = page.locator('.project-card').nth(2).bounding_box()
        left_arrow = page.locator('.carousel-prev').bounding_box()
        right_arrow = page.locator('.carousel-next').bounding_box()
        assert left_arrow['x'] + left_arrow['width'] <= first_card['x']
        assert right_arrow['x'] >= third_card['x'] + third_card['width']
        assert abs(left_arrow['y'] + 22 - (first_card['y'] + first_card['height']/2)) < 2
        dots = page.locator('.carousel-dot').evaluate_all('els=>els.map(e=>e.getBoundingClientRect().x)')
        assert 20 <= dots[1] - dots[0] <= 24
        track.focus()
        page.keyboard.press('End')
        assert page.locator('.carousel-next').is_disabled()
        page.keyboard.press('Home')
        assert page.locator('.carousel-prev').is_disabled()
        assert track.evaluate('e=>getComputedStyle(e).outlineStyle') != 'none'

        # Autoplay resumes itself after hover/keyboard interaction ends.
        page.locator('.wordmark').focus()
        page.mouse.move(0,0)
        page.wait_for_function('document.querySelector(".project-carousel").dataset.autoplay==="playing"')
        page.wait_for_function('document.querySelector(".projects-grid").scrollLeft>900', timeout=8500)
        track.hover()
        page.wait_for_timeout(500)
        paused_at = track.evaluate('e=>e.scrollLeft')
        assert carousel.get_attribute('data-autoplay') == 'paused'
        page.wait_for_timeout(6400)
        assert abs(track.evaluate('e=>e.scrollLeft')-paused_at)<1
        page.mouse.move(0,0)
        page.wait_for_function('document.querySelector(".project-carousel").dataset.autoplay==="playing"')
        page.wait_for_function('document.querySelector(".projects-grid").scrollLeft<1', timeout=8500)
        page.locator('[data-project="incident-tracker"] .text-link').focus()
        assert carousel.get_attribute('data-autoplay') == 'paused'
        page.locator('.wordmark').focus()
        assert carousel.get_attribute('data-autoplay') == 'playing'
        track.hover()
        assert original_cards == page.locator('.project-card').evaluate_all('cards=>cards.map(e=>e.outerHTML)')
        page.locator('#projects').screenshot(path=str(OUTPUT/'desktop.png'), style='.site-header {visibility:hidden}')
        page.set_viewport_size({'width':768,'height':1000})
        page.wait_for_function('document.querySelectorAll(".carousel-dot").length===3')
        page.locator('#projects').screenshot(path=str(OUTPUT/'tablet.png'), style='.site-header {visibility:hidden}')

        touch_context = browser.new_context(is_mobile=True,has_touch=True,viewport={'width':390,'height':844})
        touch = touch_context.new_page()
        touch.goto(URL)
        touch.evaluate('document.fonts.ready')
        touch.locator('.projects-grid').scroll_into_view_if_needed()
        touch_track = touch.locator('.projects-grid')
        box = touch_track.bounding_box()
        y = min(700, max(140, box['y'] + box['height']*.35))
        cdp = touch_context.new_cdp_session(touch)
        await_touch = lambda kind,points: cdp.send('Input.dispatchTouchEvent', {'type':kind,'touchPoints':points})
        await_touch('touchStart',[{'x':330,'y':y}])
        for x in [300,260,220,180,140,100,60]:
            await_touch('touchMove',[{'x':x,'y':y}])
            touch.wait_for_timeout(20)
        assert touch.locator('.project-carousel').get_attribute('data-autoplay') == 'paused'
        await_touch('touchEnd',[])
        touch.wait_for_function('document.querySelector(".projects-grid").scrollLeft>200')
        touch.wait_for_timeout(750)
        touch.locator('.carousel-dot').first.tap()
        touch.wait_for_function('document.querySelector(".projects-grid").scrollLeft<1')
        touch.wait_for_timeout(500)
        assert touch_track.evaluate('e=>e.scrollLeft') < 1, 'The selected project page must remain aligned'
        touch.locator('.project-carousel').screenshot(path=str(OUTPUT/'mobile.png'), style='.site-header, .skip-link {visibility:hidden}')
        assert touch_track.evaluate('e=>e.scrollLeft') < 1
        touch_context.close()

        reduced_context = browser.new_context(reduced_motion='reduce',viewport={'width':1440,'height':1000})
        reduced = reduced_context.new_page()
        reduced.goto(URL)
        assert reduced.locator('.carousel-rotation').count() == 0
        assert reduced.locator('.project-carousel').get_attribute('data-autoplay') == 'paused'
        reduced.locator('.carousel-next').click()
        assert reduced.locator('.projects-grid').evaluate('e=>e.scrollLeft') > 900
        reduced_context.close()

        fallback_context = browser.new_context(java_script_enabled=False,viewport={'width':390,'height':844})
        fallback = fallback_context.new_page()
        fallback.goto(URL)
        assert not fallback.locator('.carousel-controls').is_visible()
        assert fallback.locator('.project-card').count() == 6
        assert fallback.locator('.projects-grid').evaluate('e=>e.scrollWidth>e.clientWidth')
        fallback_context.close()
        assert not errors, errors
        print(json.dumps({'status':'passed','responsive':responsive,'checks':['arrows','dots','keyboard','autoplay','hover pause','interaction pause','autoplay wrap','touch swipe','reduced motion','no-JS fallback','card preservation'],'errors':errors,'screenshots':str(OUTPUT)},indent=2))
        browser.close()
finally:
    server.shutdown()
