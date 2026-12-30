from pathlib import Path
import runpy
import unittest

a = runpy.run_path(str(Path(__file__).with_name('accept.py')))


class Review(unittest.TestCase):
    def test_artifacts(self):
        compare = a['compare']
        self.assertRaises(ValueError, compare, {}, {})
        self.assertRaises(ValueError, compare, {'file':'a'}, {'file':'b'})
        self.assertRaises(ValueError, compare, {'file':'a'}, {'file':'a','extra':'a'})
        self.assertEqual(len(compare({'file':'a'}, {'file':'a'})),64)

    def test_ownership(self):
        rows = [dict(id=k,owner='QA',area=k,severity='high',status='open',finding='pending',next='rerun')
                for k in a['REQUIRED']]
        self.assertEqual(len(a['findings'](rows)),len(rows))
        self.assertRaises(ValueError,a['findings'],rows[:-1])
        self.assertRaises(ValueError,a['findings'],rows+[rows[0]])
        rows[0]['owner']=''
        self.assertRaises(ValueError,a['findings'],rows)

    def test_controls(self):
        labels = [v for group in a['CONTROLS'].values() for v in group]
        lines = [chr(10004)+' '+name for name in labels]
        a['controls']('\n'.join(lines))
        self.assertRaises(ValueError,a['controls'],'\n'.join(lines[:-1]))
        self.assertRaises(ValueError,a['controls'],'\n'.join(lines+lines[:1]))

    def test_tail(self):
        rows = [dict(tool='load',exit=0,args=[n],rows=[dict(peakKiB=100,samples={
            k:[1]*30 for k in ['warm','cold','scene','independent','appendWithDouble']})]) for n in [100,1000,5000,10000,25000]]
        self.assertEqual(a['check_runs'](rows),[])
        times = rows[-1]['rows'][0]['samples']['scene']
        times[0:2]=[31,32]
        self.assertEqual(a['check_runs'](rows),['25000 scene'])
        times.pop()
        self.assertRaises(ValueError,a['check_runs'],rows)


if __name__=='__main__':
    unittest.main()
