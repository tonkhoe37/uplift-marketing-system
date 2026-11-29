import unittest
from app.batch_statistics import summarize_features

class BatchStatisticsTest(unittest.TestCase):
    def test_missing_values(self):
        data = summarize_features([{'age':23,'spend':0},{'age':None,'spend':20},{'age':40}])
        self.assertEqual(data['total_customers'],3)
        self.assertEqual(sum(x['count'] for x in data['age_distribution']),3)
        spend = next(x for x in data['features'] if x['name']=='spend')
        self.assertEqual(spend['mean'],10)
        self.assertEqual(spend['missing_count'],1)
    def test_empty(self):
        self.assertEqual(summarize_features([]),{'total_customers':0,'features':[],'age_distribution':[]})

if __name__=='__main__': unittest.main()
