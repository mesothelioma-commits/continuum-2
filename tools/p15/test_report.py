import runpy
from pathlib import Path
import unittest

report = runpy.run_path(str(Path(__file__).with_name('report.py')))


class Evidence(unittest.TestCase):
    def test_unverified(self):
        complete = report['complete']
        self.assertFalse(complete([]))
        self.assertTrue(complete([{'status':'pass'}]))
        for status in ('blocked','unverified','unknown','failed'):
            self.assertFalse(complete([{'status':'pass'},{'status':status}]))

    def test_detectors(self):
        parser = runpy.run_path(str(Path(__file__).with_name('faults.py')))
        caught = parser['caught']
        titles = parser['EXPECTED']
        lines = ['commit abc, node v24.24.0']
        for code,title in titles.items():
            lines.extend(['CAUGHT  track15'+code+' fault','    by: another suite','    by: '+title+'control'])
        log = '\n'.join(lines+['4/4 caught (of 103, chosen by: track15)'])
        self.assertTrue(caught(log,'abc'))
        self.assertFalse(caught(log,'wrong'))
        self.assertFalse(caught(log.replace('track15a','track15b'),'abc'))
        self.assertFalse(caught(log.replace(titles['c'],titles['d']),'abc'))
        self.assertFalse(caught(log.replace('CAUGHT  track15a','BROKEN  track15a'),'abc'))
        self.assertFalse(caught(log.replace('4/4','3/4'),'abc'))

    def test_trace(self):
        validate = report['validate_trace']
        for record in ((1,'a','b'),(2,'a','a')):
            with self.assertRaises(ValueError):
                validate({'x':record},'x',1)
        data = {'x':(1,'a','a')}
        validate(data,'x',1)
        with self.assertRaises(ValueError):
            validate(data,'x',1)

    def test_proof(self):
        for lines in ({},{'x':[1,2]},{'x (skipped)':[1]}):
            with self.assertRaises(ValueError):
                report['proof'](lines,['x'])
        self.assertEqual(report['proof']({'x':[8]},['x']),[8])


if __name__ == '__main__':
    unittest.main()
