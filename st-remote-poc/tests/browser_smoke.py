import subprocess, time, os, urllib.request
from playwright.sync_api import sync_playwright, expect

base = 'http://127.0.0.1:' + os.environ.get('ST_POC_TEST_PORT','18876')
p=subprocess.Popen(['node','tests/mock-host.mjs'])
try:
    delay=0.25
    while delay<2:
        try:
            urllib.request.urlopen(base+'/test/count',timeout=1)
            break
        except OSError:
            time.sleep(delay)
            delay*=2
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),headless=True,args=['--no-sandbox'])
        pc=b.new_page(viewport={'width':1100,'height':800})
        phone=b.new_page(viewport={'width':390,'height':844},is_mobile=True,has_touch=True)
        errors=[]
        late = os.environ.get('ST_POC_LATE_IMAGE') == '1'
        if late:
            def hold_first_image_until_second_reply(route):
                response = route.fetch()
                rows = response.json()
                if not any(row.get('send_date') == 'a2' for row in rows):
                    for row in rows:
                        if row.get('send_date') == 'a1':
                            row.pop('extra', None)
                            row['mes'] = row['mes'].split('<bbi_image>')[0]
                route.fulfill(response=response, json=rows)
            phone.route('**/api/chats/get', hold_first_image_until_second_reply)
        for page,mode,role in [(pc,'pc','此页接单（电脑）'),(phone,'phone','此页遥控（手机）')]:
            page.on('pageerror',lambda e:errors.append(str(e)))
            page.goto(base+'/?mode='+mode)
            page.get_by_role('button',name='st-remote · 跨设备遥控',exact=True).click()
            page.get_by_role('button',name=role).click()
        phone.get_by_role('textbox',name='发给电脑酒馆').fill('实机前烟测')
        phone.get_by_role('button',name='发送到电脑').click(timeout=16000)
        phone.get_by_role('textbox',name='发给电脑酒馆').fill('第二句未发草稿')
        expect(phone.get_by_text('模拟回复 1',exact=True)).to_be_visible(timeout=18000)
        picture = phone.get_by_role('img',name='柏宝绘生成图片')
        if not late:
            expect(picture).to_be_visible(timeout=18000)
            phone.wait_for_function("document.querySelector('.nvui-remote-image')?.naturalWidth > 0",timeout=18000)
            picture.evaluate("el => { window.preservedPicture=el; }")
        else:
            expect(picture).to_have_count(0)
        expect(phone.get_by_role('textbox',name='发给电脑酒馆')).to_have_value('第二句未发草稿')
        expect(phone.get_by_role('button',name='发送到电脑')).to_be_enabled(timeout=18000)
        phone.get_by_role('button',name='发送到电脑').click()
        expect(phone.get_by_text('模拟回复 2',exact=True)).to_be_visible(timeout=18000)
        if not late:
            assert picture.first.evaluate("el => el === window.preservedPicture")
        else:
            a_row = phone.locator('.nvui-remote-message').filter(has_text='模拟回复 1')
            phone.wait_for_function("Array.from(document.querySelectorAll('.nvui-remote-message')).find(e=>e.textContent.includes('模拟回复 1'))?.querySelector('img')?.naturalWidth > 0",timeout=18000)
            expect(a_row.get_by_role('img',name='柏宝绘生成图片')).to_be_visible()

        assert phone.request.get(base+'/test/count').json()['sends']==2
        phone.locator('.nvui-bottom-nav').get_by_text('诊断').click()
        expect(phone.locator('.nvui-remote-logs')).to_contain_text('手机已加载新图',timeout=5000)
        expect(phone.locator('.nvui-remote-logs')).to_contain_text('手机正在重试加载',timeout=5000)
        lines=phone.locator('.nvui-remote-logs').inner_text().splitlines()
        renders=[line for line in lines if any(label in line for label in ['手机已加载新图','手机已渲染新回复','手机正在重试加载'])]
        assert renders and all('画面未关联' in line for line in renders),lines
        assert len({line.split()[1] for line in lines if '手机请求已入队' in line}) == 2,lines
        assert not any('实机前烟测' in line for line in lines)
        assert not errors,errors
        b.close()
    print('PASS: A 的图晚于 B 的回复，仍显示在 A，手机画面日志不冒认任务编号' if late else 'PASS: 模拟双端两次各执行一次，不刷新、保留草稿、图片重试恢复、旧图节点不重建、日志无正文')
finally:
    p.terminate();p.wait()
