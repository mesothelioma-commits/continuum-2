import runpy
import unittest
from pathlib import Path

review = runpy.run_path(str(Path(__file__).with_name('review.py')))
gate = runpy.run_path(str(Path(__file__).with_name('gate_check.py')))


class Qualification(unittest.TestCase):
    def test_sampling(self):
        ids = review['selection'](1,[1,9])
        self.assertEqual(len(set(ids)),22)
        self.assertTrue({1,9}<=set(ids))
        self.assertEqual(ids,review['selection'](1,[9,1]))
        with self.assertRaises(ValueError):
            review['selection'](101,[99])

    def test_quality(self):
        w = dict.fromkeys(review['TRAITS'],0)
        w.update({key:[100,100] for key in review['GOALS']})
        w.update(start=1,flagged=[],human=True,independent=True,agency=0,privacy=0,stage='none',
                 reviewed=review['selection'](1,[]),contradictions=[0,20],filler=[4,100])
        def status(**update):
            return review['score']([{**w,**update}])[0]['status']
        self.assertEqual(status(),'pass')
        self.assertEqual(status(privacy=1,stage='context'),'fail')
        self.assertEqual(status(agency=1,stage='prose'),'fail')
        self.assertEqual(status(filler=[5,100],stage='prose'),'fail')
        self.assertEqual(status(time=[0,0]),'unmeasured')
        with self.assertRaises(ValueError):
            status(reviewed=[])
        with self.assertRaises(ValueError):
            review['score']([w,w])

    def test_party(self):
        seats = [dict(seat=i,tester=i,device='ios',onboarded=True) for i in range(1,6)]
        rounds = [dict(round=i,checkedSeats=[1,2,3,4,5],private=True,acknowledged=True,
                       exactlyOnce=True,accounted=True,pause=True,reconnect=True,gmRecovery=True) for i in range(1,21)]
        data = dict(approvedCopy=True,human=True,seats=seats,rounds=rounds)
        self.assertEqual(review['party'](data)['projections'],100)
        with self.assertRaises(ValueError):
            review['party']({**data,'rounds':rounds[:-1]})
        seats[-1]['tester']=1
        with self.assertRaises(ValueError):
            review['party'](data)
        seats[-1]['tester']=5
        rounds[-1]['private']=False
        with self.assertRaises(ValueError):
            review['party'](data)

    def test_replay(self):
        base = dict(count=100,seed=16001,hash='a'*64)
        rows = [dict(**base,at=x) for x in range(25,101,25)]
        rows.append(dict(**base,completed=100,extract=100,checks=4,retries=4,forks=0,restores=0,
                         transfers=1,pauseMs=300001,windows=[dict(through=100,turns=100,recalledInPrompt=True)]))
        gate['campaign'](rows,100,16001)
        with self.assertRaises(ValueError):
            gate['campaign'](rows[1:],100,16001)
        rows[-1]['pauseMs']=10
        with self.assertRaises(ValueError):
            gate['campaign'](rows,100,16001)


if __name__=='__main__':
    unittest.main()
