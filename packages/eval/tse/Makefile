.PHONY: eval test install

eval:
	python -m tse.runner --dataset data/example_dataset.jsonl --output-dir ./eval_output

test:
	python -m pytest tests/ -v

install:
	pip install -e .
