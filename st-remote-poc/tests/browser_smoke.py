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
        for page,mode,role in [(pc,'pc','此页接单（电脑）'),(phone,'phone','此页遥控（手机）')]:
            page.on('pageerror',lambda e:errors.append(str(e)))
            page.goto(base+'/?mode='+mode)
            page.get_by_role('button',name='跨设备遥控',exact=True).click()
            page.get_by_role('button',name=role).click()
        phone.get_by_role('textbox',name='发给电脑酒馆').fill('实机前烟测')
        phone.get_by_role('button',name='发送到电脑').click(timeout=16000)
        phone.get_by_role('textbox',name='发给电脑酒馆').fill('第二句未发草稿')
        expect(phone.get_by_text('模拟回复 1',exact=True)).to_be_visible(timeout=18000)
        picture = phone.get_by_role('img',name='柏宝绘生成图片')
        expect(picture).to_be_visible(timeout=18000)
        phone.wait_for_function("document.querySelector('.nvui-remote-image')?.naturalWidth > 0",timeout=18000)
        picture.evaluate("el => { window.preservedPicture=el; }")
        expect(phone.get_by_role('textbox',name='发给电脑酒馆')).to_have_value('第二句未发草稿')
        expect(phone.get_by_role('button',name='发送到电脑')).to_be_enabled(timeout=18000)
        phone.get_by_role('button',name='发送到电脑').click()
        expect(phone.get_by_text('模拟回复 2',exact=True)).to_be_visible(timeout=18000)
        assert picture.first.evaluate("el => el === window.preservedPicture")
        assert phone.request.get(base+'/test/count').json()['sends']==2
        phone.locator('.nvui-bottom-nav').get_by_text('诊断').click()
        expect(phone.locator('.nvui-remote-logs')).to_contain_text('手机已加载新图',timeout=5000)
        expect(phone.locator('.nvui-remote-logs')).to_contain_text('手机正在重试加载',timeout=5000)
        assert not any('实机前烟测' in x for x in [phone.locator('.nvui-remote-logs').inner_text()])
        assert not errors,errors
        b.close()
    print('PASS: 手机遥控 → 电脑模拟原生发送 → 手机无刷新收回复和图、保留草稿；两次提交各执行一次，图片首请求失败后恢复，已有图卡未重建，日志不含正文')
finally:
    p.terminate();p.wait()
