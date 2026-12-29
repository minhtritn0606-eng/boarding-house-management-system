import os
import sys
import unittest

AI_SERVICE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if AI_SERVICE_DIR not in sys.path:
    sys.path.insert(0, AI_SERVICE_DIR)

import joblib
import train


class TestChatbotNlpV2(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        model_path = os.path.join(AI_SERVICE_DIR, "models", "intent_model.joblib")
        cls.model = joblib.load(model_path)

    def _predict(self, query: str):
        norm = train.normalize_vi_text(query)
        probs = self.model.predict_proba([norm])[0]
        idx = int(probs.argmax())
        return str(self.model.classes_[idx]), float(probs[idx])

    def test_nine_intents_including_out_of_scope(self):
        classes = set(self.model.classes_)
        expected = {
            "greeting",
            "search_room",
            "ask_current_room",
            "ask_contact_booking",
            "ask_deposit_contract",
            "ask_utilities",
            "ask_create_post",
            "ask_thanks_bye",
            "out_of_scope",
        }
        self.assertEqual(classes, expected)

    def test_in_scope_and_out_of_scope_predictions(self):
        cases = [
            ("phòng tầm 2tr5 ở đường Lê Trung Đình", "search_room"),
            ("phòng nào rẻ nhất ở Ngũ Hành Sơn?", "search_room"),
            ("phòng này giá bao nhiêu", "ask_current_room"),
            ("làm sao đặt lịch xem phòng", "ask_contact_booking"),
            ("đặt cọc mấy tháng vậy bạn", "ask_deposit_contract"),
            ("giá điện nước đà nẵng tính sao", "ask_utilities"),
            ("tôi muốn đăng bài cho thuê phòng", "ask_create_post"),
            ("cảm ơn trợ lý nhiều", "ask_thanks_bye"),
            ("hôm nay thời tiết đà nẵng thế nào", "out_of_scope"),
            ("viết code python giúp tôi", "out_of_scope"),
            ("hôm nay ăn gì ngon", "out_of_scope"),
        ]
        for query, expected_intent in cases:
            pred, conf = self._predict(query)
            self.assertEqual(
                pred,
                expected_intent,
                msg=f"Query={query!r}: expected={expected_intent}, got={pred} (conf={conf:.3f})",
            )
            self.assertGreaterEqual(conf, 0.45, msg=f"Low confidence on {query!r}: {conf:.3f}")


if __name__ == "__main__":
    unittest.main()
