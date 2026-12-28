"""Offline release checks. No external downloads, model execution or license acceptance."""
import hashlib
import io
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
from types import SimpleNamespace
from contextlib import ExitStack
import zipfile

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE / 'setup'), str(HERE / 'portable_config/cinema-tools')]
import install
import subtitles


class InstallTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.active = self.root/'CinemaRuntime'
        self.cache = self.root/'cache'
        self.cache.mkdir()
        state = patch.multiple(install, BASE=self.root, CACHE=self.cache, RUNTIME=self.active)
        state.start()
        self.addCleanup(state.stop)

    def test_hash_cache_and_bad_download_are_separate(self):
        key = hashlib.sha256(b'known fixture').hexdigest()
        dest = self.cache/key
        dest.write_bytes(b'known fixture')
        with patch.object(install.sp, 'Popen', side_effect=AssertionError('network not expected')):
            self.assertEqual(install.fetch('https://invalid.example/file',key),dest)
            with self.assertRaises(ValueError):
                install.fetch('http://invalid.example/file',key)
        dest.write_bytes(b'damaged')
        class BadDownload:
            returncode = 0
            def __init__(self, cmd, **kwargs):
                Path(cmd[cmd.index('--output')+1]).write_bytes(b'corrupt')
            def poll(self):
                return 0
        with patch.object(install.sp,'Popen',BadDownload):
            with self.assertRaises(ValueError):
                install.fetch('https://invalid.example/file',key)
        self.assertNotEqual(install.digest(dest),key)
        self.assertFalse((self.cache/(key+'.part')).exists())

    def test_existing_unowned_directory_is_never_replaced(self):
        self.active.mkdir()
        with self.assertRaises(RuntimeError):
            install.validate(self.active)

    def test_rollback_restores_previous_runtime(self):
        self.active.mkdir()
        (self.active/'cinema-ready.json').write_text('{"app":"Cinema Player"}','ascii')
        marker=self.active/'player.txt'
        marker.write_text('old','ascii')
        with self.assertRaises(OSError):
            install.promote(self.root/'does-not-exist')
        self.assertEqual(marker.read_text('ascii'),'old')

    def test_activation_keeps_old_tree_and_resume(self):
        self.active.mkdir()
        (self.active/'cinema-ready.json').write_text('{"app":"Cinema Player"}','ascii')
        fn=Path('portable_config/cache/watch_later/xyz')
        (self.active/fn).parent.mkdir(parents=True)
        (self.active/fn).write_text('start=12.5','ascii')
        stage=self.root/'next'
        stage.mkdir()
        install.promote(stage)
        self.assertEqual((self.active/fn).read_text('ascii'),'start=12.5')
        self.assertEqual(len(list(self.root.glob('CinemaRuntime.backup-*'))),1)

    def test_reject_unsafe_zip_member(self):
        stream=io.BytesIO()
        with zipfile.ZipFile(stream,'w') as archive:
            archive.writestr('../outside','no')
        with zipfile.ZipFile(stream) as archive, self.assertRaises(ValueError):
            install.extract(archive,self.cache)

    def test_runtime_keeps_distinct_vs_versions(self):
        self.assertEqual(install.VERSIONS['trt'][0],76)
        self.assertEqual(install.VERSIONS['vulkan'][0],82)
        env=install.environment(self.active)
        self.assertEqual(Path(env['VSSCRIPT_PATH']),self.active/'Lib/site-packages/vapoursynth/vsscript.dll')
        self.assertEqual(env['PYTHONNOUSERSITE'],'1')

    def _simulate_provisioning(self, backend, previous=False):
        # Exercise only orchestration. No binaries, terms prompts, downloads or actual models.
        (self.root/'package.json').write_text('{}','ascii')
        if previous:
            self.active.mkdir()
            (self.active/'cinema-ready.json').write_text('{"app":"Cinema Player","mode":"trt","partial":true}','ascii')
            (self.active/'note.txt').write_text('previous','ascii')
        def unavailable(*a, **k):
            raise RuntimeError('unsupported device')
        def base(stage, mode):
            (stage/'synthetic').write_text(mode,'ascii')
        def vk(*a):
            if backend=='shaders':
                unavailable()
            return {'ai_fps':40}
        fake={'shaders':SimpleNamespace(install=lambda *a, **k:dict(profiles=['fixture'],vision=True,failed=[])),
              'tensorrt_setup':SimpleNamespace(install=unavailable),'vulkan':SimpleNamespace(install=vk)}
        with ExitStack() as stack:
            stack.enter_context(patch.dict(sys.modules, fake))
            stack.enter_context(patch.object(install.shutil,'disk_usage',return_value=SimpleNamespace(free=20*1024**3)))
            stack.enter_context(patch.multiple(install,HERE=self.root,put_base=base,log=lambda *a:None))
            probe=stack.enter_context(patch.object(install,'smoke'))
            stack.enter_context(patch.object(install,'fetch',side_effect=AssertionError('unexpected network request')))
            self.assertEqual(install.configure('trt'),2)
            self.assertEqual(probe.call_args.args[1],backend)
        state=json.loads((self.active/'cinema-ready.json').read_text('utf8'))
        if previous:
            self.assertEqual((self.active/'note.txt').read_text('ascii'),'previous')
            self.assertEqual(state['mode'],'trt')
        else:
            self.assertEqual(state['mode'],backend)
            self.assertEqual(state['requested'],'trt')
            self.assertTrue(state['partial'])
        self.assertFalse(list(self.root.glob('.setup-*')))

    def test_auto_fallback_to_vulkan(self):
        self._simulate_provisioning('vulkan')

    def test_auto_fallback_to_shaders(self):
        self._simulate_provisioning('shaders')

    def test_failed_upgrade_does_not_replace_previous_backend(self):
        self._simulate_provisioning('vulkan',previous=True)

    def test_preserve_subtitle_binding_when_pruning_shader_menus(self):
        import shaders
        profile=HERE/'portable_config'
        config,keys=((profile/n).read_text('utf-8-sig') for n in ('mpv.conf','input.conf'))
        available=set(shaders.REFERENCES.findall(config+'\n'+keys))
        self.assertEqual(available|{'vision'},set(json.loads((HERE/'setup/shaders.json').read_text('utf-8-sig'))['files']))
        for assets in (set(),available):
            profiles=shaders._menus(self.root,config,keys,assets)
            after=(self.root/'input.conf').read_text('utf8')
            self.assertIn('Ctrl+Shift+u script-binding cinema_subtitles/search',after)
            self.assertIn('[cinema-external]',(self.root/'mpv.conf').read_text('utf8'))
            self.assertEqual(len(profiles),10 if assets else 0)

    def test_standalone_subtitle_archive_picks_exact_episode(self):
        info=subtitles.identify({'name':'Example.S03E12.WEB-DL'})
        stream=io.BytesIO()
        correct=b'1\n00:00:00,000 --> 00:00:01,000\nHello\n'
        with zipfile.ZipFile(stream,'w') as archive:
            archive.writestr('Example.S03E11.srt',b'wrong episode')
            archive.writestr('../Example.S03E12.srt',b'wrong path')
            archive.writestr('Example.S03E12.srt',correct)
        self.assertEqual(subtitles.unpack(stream.getvalue(),'Example.zip',info,'English'),(correct,'.srt'))
        with self.assertRaises(subtitles.Problem):
            subtitles.validate(b'<html>verification</html>','.srt')


if __name__=='__main__':
    unittest.main()
